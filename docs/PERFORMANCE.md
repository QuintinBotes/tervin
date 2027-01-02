# Performance

Measured numbers for the paths where Tervin's own speed is what the user feels, with
the method beside each one so a reader can take it again and disagree.

## What this file is, and what happened to the one before it

There was a longer document here — OSC scanning, the daemon socket, trigger matching,
fuzzy matching, universal search, a renderer comparison and a per-process memory table.
It was deleted in `71111ef` ("Cut the documentation to what describes the product",
24 August 2026), which names "the performance page" among seven paths it removed. The
measurements in it were not withdrawn and were not shown to be wrong; the document was
cut, and thirty-six citations across fourteen files went on pointing at it.

Those figures are still readable, in full, at `git show 71111ef^:docs/PERFORMANCE.md`.
That is where a citation naming a section this file does not have — "the memory table",
"the fuzzy-matching corpora", "Against a terminal on the same machine" — should be
followed to. They are not copied forward here, because republishing a measurement under
a new date is a claim that it was taken again, and it was not.

What is below was taken on 28 August 2026 and is stated in the register the rest of the
repository uses: how it was measured, on what, and what the number does not cover.

## Startup, with several panes restored

### How it was measured

The real application rather than a harness: `pnpm e2e:build` (the production Vite bundle,
plus `cargo build -p tervin-app --features e2e`), launched directly with a throwaway
`HOME` and `TAURI_WEBDRIVER_PORT`, driven over raw W3C WebDriver against the embedded
`tauri-plugin-wdio-webdriver`. Temporary `performance.now()` marks were pushed into a page
global and read back with `execute/sync`. The marks are reverted: `main.tsx` and
`TerminalPane.tsx` are byte-identical to what they were before, and `App.tsx` differs by the
one change below and nothing else.

The throwaway `HOME` holds an empty `.zshrc` — so the shell in each pane starts in about
30 ms and does not hide Tervin's own cost — and a `workspace.sqlite3` naming this
repository as the project and answering the setup flow, which is what `tests/e2e/fixture.ts`
writes and for the same reasons. A five-pane session is written into that profile through
`workspace_save`, the app is stopped, and each measured launch is a cold restore of it.

Apple Silicon, macOS Darwin 25.6.0. Dev profile, which this workspace configures as
"optimized + debuginfo" — **not** `--release`. Medians of five launches, milliseconds
after the moment the process was spawned.

### Where a five-pane launch goes

Medians of five launches each side, with the range of the five beside them.

| | before | after |
|---|---|---|
| process start to the page's `timeOrigin` | 432 | 426 |
| ... to the startup effect running | 609 | 609 |
| the awaited `Promise.all` inside it | **76** (74–83) | **5** (4–8) |
| ... to the first pane's mount effect | 717 (703–756) | 652 (643–670) |
| ... to the last pane's mount effect finishing | 844 | 777 |
| ... to the first `ptySpawn` being asked for | **889** (868–921) | **825** (794–835) |
| ... to the last pane's first byte from its shell | **967** (952–996) | **913** (882–932) |
| all five mounts, summed | 102 | 102 |
| `term.open(host)` within them, summed | 54 | 54 |

The two columns are the same build with one line moved; nothing else differs, and both
carried the same temporary marks, so the difference between them is not the instrument.
Neither range overlaps on the three rows that matter, which is the whole of the claim: five
launches is not enough to publish a median as a property of the machine, but it is enough to
say the two arrangements are not the same arrangement.

### What was blamed, and what was done about it

`refreshGit` was inside the `Promise.all` the startup effect awaits before it restores the
session, so every pane in the window waited for it. It ran `git status` porcelain v2 over
the working tree — 790 tracked files here, a few edits — and cost **76 ms of the 76 ms the
whole array took**. The other five members settled in 3 to 5 ms each. A `Promise.all` is
only ever as quick as its slowest member, and this one's slowest member was the size of
the user's repository rather than anything Tervin does.

Moving it out of the await took the first `ptySpawn` from 889 ms to 825 ms and the last
pane's first byte from 967 ms to 913 ms. The call still runs, and still lands: it now
resolves alongside the mounts instead of in front of them.

This is the second time the same defect has been fixed in the same array. The first was
agent discovery, which spawns a subprocess per configured agent and measured 3351 ms of a
4006 ms cold start before it was moved. The rule that came out of it is in
`app.bootorder.dom.test.tsx`, which fails if either goes back: **the awaited part of
startup may hold only work whose cost the window controls.**

Why moving it is safe rather than merely faster: `gitStatus` starts `null`, every reader
already draws that state, and the window has painted a frame in it before the startup
effect runs at all. What changed is when the panes are made, not anything on screen.

### The larger costs, which are not Tervin's

The two items that outrank everything in the table are both outside this repository. They
were taken in the measure-only pass that preceded the change above — same machine, same
instrument, and stated here rather than left in a commit message because the ranking is the
part a reader needs and the fixed row is the small end of it.

**The user's login shell — 2811 to 3868 ms per pane.** Every pane runs the user's real
interactive login shell, which is the product working. Standalone, `zsh -l -i -c exit` on
this machine takes 2.97 s in the owner's real `HOME` and 0.03 s in an empty one; splitting
it, `zsh -l -c exit` with no `.zshrc` is 0.25 s and `zsh -i -c exit` with no `.zprofile` is
1.19 to 1.48 s, so nearly all of it is `.zshrc` — oh-my-zsh, nvm, and `pyenv init -` run
three times. Concurrency contends: one shell takes 2.33 s, five take 2.61 to 3.38 s each.
Tervin cannot make somebody's dotfiles faster and must not decline to run them, so this is
recorded rather than fixed. It is also why the measurements above use an empty `HOME`:
against the real one, Tervin's whole share of a five-pane launch is about 1.07 s of 4.8 s.

**Process launch to the page's `timeOrigin` — 426 to 546 ms, flat in the number of panes.**
Tauri and WKWebView starting, before a line of the bundle has evaluated. No code in this
repository is running yet.

### What else has been measured

The five below are also from the measure-only pass. Three of them are hypotheses that were
killed with a number, which is worth as much as the one that was confirmed: they are the
changes not to make.

- **Bundle evaluation, 158 ms — now the largest item that is Tervin's.** Of the 181 ms
  between the page's `timeOrigin` and the startup effect, 158 is the module graph evaluating
  and 23 is React's first render and commit. That split comes from a separate set of five
  launches on the fixed build carrying two extra marks, one at the top of `main.tsx` and one
  immediately before `createRoot().render()`; the two are 0 ms apart, so nothing sits between
  the bundle finishing and React starting. The bundle is a single chunk and the build already
  warns about it, so splitting out what the first frame does not need is the fix this number
  points at — a change large enough to want its own measurement rather than a line in this
  one.
- **`term.open(host)` grows with the number of terminals already open, and nobody knows
  why** — 12.2 ms a pane at five, 28.8 at twelve, where the whole mount goes from 135 ms to
  621. Three explanations were tested and are false: forced layout costs 0.0 ms at both
  counts, the document holds one stylesheet of 260 rules at both counts, and the grid is
  smallest where the cost is highest. Attributing it further needs instrumentation inside
  `@xterm/xterm`, which nobody has patched. **Superseded**: the section below took it again
  on xterm.js 6.0 and the growth is not there. The figures here are left as taken rather
  than corrected, because they were correct on the build they were taken on.
- **WebGL is not the cost.** `new WebglAddon()` is 0.0 ms a pane at every count up to
  twelve, and `term.loadAddon(webgl)` — where the context is actually created — is 7.6 ms a
  pane at five and 7.9 at twelve, flat rather than contended. All twelve contexts attached
  and no fallback fired. It is 3% of a five-pane launch, and the shape suggested for
  attaching contexts only to visible panes would buy that 3% at the price of a blank first
  frame and a more complicated fallback marker.
- **Fonts are not the cost.** Every family the terminal asks for is local or generic, and
  `ui/src/design/fonts.css` declares `@font-face` for the interface's faces and the
  terminal's default, JetBrains Mono, all from local files, so nothing the terminal needs is
  ever fetched from a network. Confirmed behaviourally: exactly one `term.onResize`
  per pane, ever.
- **Neither is a serial spawn or the restore replay.** At twelve panes the first `ptySpawn`
  request to the last resolve is 139 ms while the durations sum to 932 — they are
  concurrent. A pane's saved screen caps at 2000 lines, about 112 KB, and writing 1 MB into
  a live pane flushes in 21 ms.

### `term.open(host)` no longer grows with the panes already open

Taken on 7 September 2026, on `@xterm/xterm@6.0.0`, because the row above is a number from
5.5 and the upgrade rewrote the two services it was about: 6.0 replaced the viewport with a
scrollable element and moved decoration and render work with it. A number from 5.5 is not a
number from 6.0, so it was taken again rather than carried forward.

| | method | five panes | twelve panes |
|---|---|---|---|
| `term.open(host)`, per pane | marks either side of `openDetached` | **2.8** (2.4–3.2) | **2.1** (1.9–2.1) |
| `term.open(host)`, summed | the same, added up | 14 (12–16) | 25 (23–25) |
| every pane's mount effect, summed | marks at the top and bottom of it | 24 (23–24) | 44 (44–47) |
| the switch to the last pane's first byte | mark at the click, mark at the first PTY chunk | 164 (163–173) | 372 (369–448) |
| process start to the page's `timeOrigin` | the spawn's wall clock against `performance.timeOrigin` | 267 (256–271) | 274 (269–282) |
| ... to the startup effect running | the mark at the top of it | 424 (413–428) | 435 (426–442) |
| the awaited `Promise.all` inside it | marks either side | 7 (7–8) | 7 (7–8) |

Medians of five launches with the range beside them, milliseconds. **The growth is gone**:
per pane the cost is flat, and at twelve it is *lower* than at five rather than 2.4 times
higher. All twelve terminals still open.

**How it was measured.** `pnpm e2e:build`, then the `--features e2e` binary launched
directly with a throwaway `HOME` and `TAURI_WEBDRIVER_PORT` and driven over raw W3C
WebDriver, exactly as the startup section above describes, with the same empty `.zshrc` and
the same fixture repository as the project. Temporary `performance.now()` marks were pushed
into a page global and read back with `execute/sync`; they are reverted, and the two files
that carried them, `main.tsx` and `TerminalPane.tsx`, are byte-identical to what they were
before. `App.tsx` carried marks too and is not byte-identical, for the reason line 33 above
already carves out for it: this commit changed `INSPECTOR_FIXED_CHROME` and the comment over
it, and that change is not the instrument. The session is a single tab
holding a row of five, then twelve, panes, written into the profile's `workspaces` table as
the row `workspace_save` writes. A warm-up launch is discarded before each set. Apple
Silicon, macOS 26.6.2, Darwin 25.6.0; dev profile, optimized with debuginfo, not `--release`.

**Two things about the method are not what the row above did, and both change what the
numbers mean.** The v3 shell opened every launch on Board when this was taken (a launch
opens on the Terminal since 2026-11-14, and nothing below has been measured again since),
and no pane mounts until the
Terminal surface is on screen, so the panes were asked for by clicking Terminal in the
surface rail and the pane rows are timed from a mark pushed immediately before that click
rather than from the process starting. And `openDetached` landed between the two
measurements: it opens each terminal outside the document, which the startup section credits
with 21.0 ms attached against 5.0 detached for the first pane. **So this measurement cannot
say how much of the improvement is the upgrade's and how much is `openDetached`'s**, and
nothing here should be read as attributing it to either. What it does say is that the shape
the old row described, a cost that climbs with each terminal already open, is not the shape
this build has.

### What none of this covers

- **This machine only.** Every figure is from one Apple Silicon laptop, and the shell
  figure in particular is a property of one person's dotfiles.
- **Not a release build.** The dev profile here is optimized with debuginfo, which is not
  what a user runs. The Rust-side figures would move.
- **Not a real `HOME`, except where it says so.** Three launches against the owner's real
  dotfiles gave 2811, 14970 and 60606 ms to first bytes. The two slow ones are most likely
  oh-my-zsh's automatic update firing in a profile that had never run it, which is an
  artefact of the method rather than something a user sees; that spread is not trusted, and
  the standalone shell timings above are what the ranking leans on.
- **Time, not memory.** The `SerializeAddon` question is about per-process footprint, and
  what was taken here is only its cost in milliseconds: 0.0 ms to construct and load, 3 to
  18 ms to serialise a pane. The memory table at `71111ef^` is still the only reading of
  the other half.
- **One tab.** Panes in a never-viewed tab do not mount at launch, so switching to one pays
  the mount, the spawn and the shell at that moment instead. That path is not measured here.
- **No reading was taken against a build with no marks in it.** An instrument-free version
  of the last row was attempted and abandoned: the obvious observable is text inside
  `.xterm-rows`, and that element is populated only by the DOM renderer — under the WebGL
  renderer a user actually gets, it stays empty however much has been drawn. Forcing the DOM
  renderer to make the check work would have measured a different mount. So both columns
  carry the same marks rather than neither, which settles the comparison between them and
  leaves the absolute numbers a few milliseconds high.

## The surfaces load when opened

"Bundle evaluation, 158 ms" above is the item this section is about, and the sentence under
it named the fix: the bundle was a single chunk, and most of what it evaluated drew a
surface nobody had opened. `App.tsx` now fetches each surface's module when somebody opens
it. What follows is what the build says about that, taken on 6 September 2026.

### How it was measured

`pnpm build` at the repository root, twice: once on `f042cfd`, the commit before the split,
and once on the commit that made it. `build.manifest` is on in `vite.config.ts` for both
sides, so which chunk holds what is read out of `ui-dist/.vite/manifest.json` rather than
guessed from a file name. Raw is the file's size on disk; gzip is Node's own
`zlib.gzipSync` at its defaults over that same file. Vite's console summary prints a gzip
figure about 1% larger for the identical file, because it compresses with settings of its
own; the two are not mixed in the tables below, which are all `zlib.gzipSync`.

macOS 26.6.2, Apple Silicon. Node v22.18.0, Vite 8.2.2, reported by the binary itself as
`vite/8.2.2 darwin-arm64 node-v22.18.0`.

### What the first frame evaluates

Bytes, raw with gzip in brackets, and one row that is not a number. **The row that matters
is the third one**, and the first two are there because the first one alone would be a much
better number than the truth: the entry chunk lost 1,017,248 bytes and 788,810 of them moved
into shared chunks that the entry statically imports and `index.html` preloads. Those are
evaluated before the first frame exactly as they were when they sat inside the entry.

| | method | before | after |
|---|---|---|---|
| the entry chunk | `pnpm build`, read from the manifest | 2,255,393 (659,433) | 1,238,145 (392,250) |
| shared chunks the entry statically imports | the same | none | 788,810 (213,290) |
| **first-load JavaScript** | the same | **2,255,393 (659,433)** | **2,026,955 (605,540)** |
| first-load CSS | the same | 59,696 (10,582) | 55,584 (9,771) |
| bundle evaluation, `timeOrigin` to the startup effect | **not taken: needs the built window** | 158 ms | not taken |

**The after column was taken twice, and the second reading is the one above.** The branch was
cut from `f042cfd`, before the Agents surface had a folder, and rebased over the Agents landing
at `6946615`, which added that folder to the tree and put it behind an `import()` in the same
step. The before column is still `f042cfd`'s, so the two columns differ by the Agents surface
as well as by the split; a before for this tree would be a build of `6946615` without the
split, and that reading was not taken.

So 228,438 raw bytes, 10.1% of the module graph, are no longer evaluated at launch. **What
that is worth in milliseconds is the last row, and it is not a number.** The 158 ms in the
before column is the one from "What else has been measured" above, taken by another method
on another day, and it is repeated here only so the row has something to be compared
against; nothing has been measured after. The method column is the whole point of the row:
the reading needs the built window and the WebDriver marks the startup section describes,
and it is taken in phase 2d's measured run.

### What is fetched when a surface is opened

| chunk | module | raw | gzip |
|---|---|---|---|
| `SettingsSurface` | `src/surfaces/settings/SettingsSurface.tsx` | 118,880 | 29,765 |
| `AgentsSurface` | `src/surfaces/agents/AgentsSurface.tsx` | 50,814 | 14,200 |
| `PlanSurface` | `src/components/PlanSurface.tsx` | 15,893 | 5,514 |
| `DebugSurface` | `src/surfaces/diagnostics/DebugSurface.tsx` | 14,464 | 4,824 |
| `ReviewSurface` | `src/surfaces/review/ReviewSurface.tsx` | 13,514 | 4,760 |
| `HistorySurface` | `src/surfaces/history/HistorySurface.tsx` | 11,929 | 4,117 |
| `LedgerSurface` | `src/surfaces/ledger/LedgerSurface.tsx` | 11,271 | 3,893 |
| all seven | | 236,765 | 67,073 |

`HistorySurface` also takes a stylesheet of its own, 1,261 raw and 496 gzip, which is not in
the CSS row above and arrives with it.

The table is the split as it was measured, and the tree has moved under it since. Spec 048
phase 2 renamed the Debug surface Diagnostics, which is the path the row above now names,
and made the Ledger and Runs views of History and Specs a view of Board, so those three
chunks are fetched by the surface that holds them rather than by the switch. `PlanSurface`
was retired before that. None of the sizes has been re-measured.

The seven sum to 236,765 while 228,438 left the first load. The 8,327-byte difference is
the split itself: seven chunks need module wrappers and cross-chunk re-exports that one
chunk did not. The gzip column is per file and does not sum meaningfully across a split at
all, because each file is compressed against its own dictionary; it is here to size the
individual fetches, not to be added up.

### The launch measurement, which was not taken

The last row of the first table is the whole of this, and this is why it reads the way it
does. The 158 ms figure came from five launches of an e2e build carrying temporary marks
read back over WebDriver, which is the method the startup section above describes; this task
had no such build, so there is no after column to put beside it. What the tables hold is the
*input* to that number rather than the number: a module graph 177,214 bytes smaller is less
to parse and evaluate, and how many of the 158 ms that is worth has not been observed by
anybody.

There is a reason to expect less than the proportion. The two shared chunks that stayed in
the first load, `TerminalPane` at 571,305 bytes and `Shortcut` at 209,722, are the expensive
modules to evaluate here, and none of the 177,214 came out of them.

### What none of this covers

- **The entry chunk's own size is not a measurement of anything on its own**, and the table
  above is arranged so that reading only its first row is hard. A split that moved every
  byte into a preloaded sibling would shrink the entry chunk to nothing and change no
  launch.
- **Two surfaces are still in the first load, on purpose.** The Terminal is never
  unmounted, so its chunk would be fetched at every launch whatever the reader opened, and
  the Agents surface has no `ui/src/surfaces/` folder to split until phase 2c's Agents task
  lands. `app.codesplit.test.ts` holds both exceptions and the reason written beside each.
- **These are bytes, not milliseconds.** Nothing here says how long a surface takes to
  appear the first time it is opened. The fetch is from the application's own bundle
  through the custom scheme the entry came from rather than over a network, and the
  `Suspense` fallback draws nothing while it happens, which is a rendering nobody has
  timed.
- **One build, one machine.** As with everything else in this file.

## The glass well, form A

> **These three sections are dated records, and the design they measured is gone.** "The
> glass well" was the old design system's name for the terminal's surface. Spec 048 replaced
> that system with two themes and one `--terminal` token per theme, and phase 8 deleted the
> old stylesheet and every `--tervin-*` token on 2026-11-15. The command cards are still
> drawn out of xterm.js decorations by `ui/src/terminal/blockcards.ts`, so the costs below
> that are about decorations still describe the product; a sentence below that names a
> token, a stylesheet or a colour of the old system describes the build it was measured on.
> The headings keep their names because `tests/e2e/well.e2e.ts` names them, and the
> scenarios in that file have not been re-run since phase 8.

Form A is phase 2d's first prototype of the Block well: every Block drawn as a card out of
xterm.js decorations, one bottom-layer `backgroundColor` decoration per row of output, a
top-layer header portalled over the row the Block starts on, and an accent bar the height of
the Block. `ui/src/terminal/blockcards.ts` is the whole of it and `docs/ARCHITECTURE.md` says
where it sits.

**It had a curtain too, for a collapse, and both were deleted on 2026-09-20.** A decoration
cannot take a row's height away, so the curtain hid a finished command's output and reclaimed
none of the space it occupied. R17 in
`.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` is the ruling and cites the form C
section below for the alternative. **Row (7) measured that control**, and the reading stays
where it is as the record of what was observed on the build that had it — the same way form
B's numbers stay below. It is the one row of the seven that is no longer re-takable, and its
scenario has gone from `tests/e2e/well.e2e.ts` with the control.

Seven measurements were asked for. **Six were taken, one was not**, and this section says
which is which at the row rather than in a footnote. **Six of the seven scenarios are still in
the tree**: row (7)'s went with the control it clicked. The scenarios are
`tests/e2e/well.e2e.ts`, the arithmetic and the file layout under them are
`tests/e2e/well.ts`, and `tests/e2e/well.test.ts` holds that arithmetic to its claims
without a window.

**Three more were taken on 2026-09-13**, after the card-less work of `9f49c92`, and they
are numbered (8), (9) and (10) in a section of their own below the seven. They were run on
a window WebKit was painting with no frame queue in front of it, which is a different
method from every row above, and their own method paragraph says what that changes.

**Rows 2, 5 and 6 were re-taken on `3e04042` on 2026-09-07, with the machine's screen
unlocked**, which is what turned row 6 from not taken into taken: a window WebKit is
painting has real animation frames to take deltas of. Each of the three rows says so again
where it bites, with its new reading beside the original locked-screen floor kept as
history. Rows 1, 3, 4 and 7 are unaffected by the lock state (row 1 is architectural, row 3
is a pixel comparison, row 4 and row 7 read the DOM directly) and are not re-taken here.

**Row 2 was taken a third time on 2026-09-13**, once the drain bound that had been refusing
it was measured and raised, and that is also the run where the clock every small mean in
this document rests on was read rather than assumed. It is the last block of row 2's section
below, it is the one a reader wanting a figure for the walk should read, and the two earlier
runs are kept beside it because each says something the other does not.

**Then the population that reading was published against was attributed**, later the same
day, on the same spec and the same commit, because half of it was elements nothing in the
product could name. "What the walk was walking" is that section. It is the one to read before
using any figure in this row as the cost of drawing Blocks: the walk iterates a list rather
than the elements, and on that pane the list was 68,466 entries of which 1,000 were the
product's.

**And then what fills that list was sampled while a pane was being used**, on the same
commit and the same hook, rather than read once at the end. "What the leak is a function of"
is that section, and it is what a reader deciding between the two forms needs after the
attribution: the list is a step to about 67,000 entries in a pane's first hundred Blocks and
two per Block afterwards, four routes out of it were tried and none recovers anything the
product is not already doing, and `docs/research/xterm-decoration-disposal.md` is the
upstream report it produced.

### How it was measured

`pnpm e2e:build`, then the `--features e2e` binary launched directly with a throwaway `HOME`
and `TAURI_WEBDRIVER_PORT` and driven over raw W3C WebDriver, exactly as the startup section
above describes. Apple Silicon, macOS 26.6.2, Darwin 25.6.0; dev profile, optimized with
debuginfo, not `--release`. `@xterm/xterm@6.0.0`. Built from `51b2d29`. The pane's renderer
was pinned to `webgl`, which is the rung a user gets, and the pin was cleared afterwards.
One pane, 72 columns by 16 rows, at a 1440 by 900 viewport on a 2x display. Medians of five
with the range beside them, milliseconds.

**Two things about the run change what every number below means, and both are stated again
where they bite.**

**The window was hidden, because the machine's screen was locked.**
`document.visibilityState` answered `hidden`, `IOConsoleUsers` carried
`CGSSessionScreenIsLocked`, `document.timeline.currentTime` was frozen at 168 ms, and a
sampler asking for animation frames was served **none in a second**. WebKit paints nothing
for such a window and runs no `requestAnimationFrame` callback for it; five WKWebView
snapshots did not drive one either. So the harness put a queue in front of
`requestAnimationFrame` and flushed it itself, and every "frame" below is one flush of that
queue timed inside the page: the product's own render callbacks, in order, including the
whole decoration walk. **What is not in these numbers is the compositing a visible window
would do after that work, so each of them is a floor rather than the whole cost.** The one
row that asked for a frame *rate* is written as not taken for the same reason.

**The instrument is not in the tree.** `TerminalPane.tsx` carried a temporary
`window.__tervinWell` exposing the pane's terminal, the card registry and the path module,
and the line was reverted before this commit, exactly as the `term.open` section above
reverted its marks. `ui/src/components/TerminalPane.tsx` is byte-identical to what it was.
Run against the tree as committed, the five scenarios that need the hook record their rows
as not taken and name it, which is the honest failure rather than a green run that measured
nothing.

One more property of the clock is load-bearing: **`performance.now()` in this WKWebView is
clamped to a millisecond.** A single frame that costs 1.4 ms reads as 1 or as 2, so the
figures below are a run's total divided by its frames rather than a median of integers,
and where a row reports `0` it means "under a millisecond" rather than "no time".

That sentence was an assumption until 2026-09-13, when row 2's re-take **measured** it:
the smallest difference between two unequal reads of `performance.now()`, over two hundred
thousand reads in the page itself, is 1 ms, in every one of a hundred measurements. It
holds, and the readings below that depend on it are not weakened. What it also settles is
the other half, which had not been stated: a mean of samples that are each 0 or 1 is a
count of clock boundaries crossed, and it is a duration only under an assumption about
where the walk's start falls against the tick. Every figure in this document of that shape
is named where it appears.

### The seven rows

| | method | reading |
|---|---|---|
| **(1)** the blur's frame cost over the WebGL canvas | `backdrop-filter` on and off under a streaming build | **not taken**: form A ships no glass panel, and all 16 ancestors of the terminal stack answer `backdrop-filter: none` in the running window |
| **(2)** the refresh walk per frame at 500 Blocks | two probe decorations bracketing `_doRefreshDecorations` | Taken on 2026-09-13 at a drained pane, five runs: **5.15 ms** (3.87 to 5.48) at the 1,978 elements (1,975 to 1,980) those runs held, rising to **8.12 ms** (5.65 to 8.53) at 11,978. **Half of those elements are the product's**: attributed later the same day, 1,000 are a card's header and accent, 977 are elements of decorations the registry had disposed, and the list the walk iterates held **68,466** entries of which 1,000 were live. With the disposed entries taken off, the same walk is **0.47 ms**. The clock ticks once a millisecond, measured, and every sample there read 3 to 8 ms. Re-taken on `3e04042`, screen unlocked: **not taken** at the 1,490 elements that run's 500 Blocks produced (0 of 60 samples in every one of 5 runs), frame cost there **5.13 ms** (5.10–5.23); **5.12 ms** (5.03–5.17) walk at 3,809 elements; **6.72 ms** (6.60–6.87) walk at 11,977. Locked-screen floor, kept as history: **0.67 ms** (0.57–0.70) at 2,988 elements, a cliff to **29.78 ms** (25.15–33.33) at 12,988 |
| **(3)** a translucent tint behind the glyphs | two frames and the pixels in them | the card's fill reaches the screen as `#12131A` under the glyphs; `allowTransparency` with an alpha background does **not** put a decoration element behind them |
| **(4)** selection, copy, search and IME under the header | four observations in the running window | copy **passes**, search **passes**, the IME view is **covered** by the header, and the drag is **not taken** |
| **(5)** reflow churn at 500 Blocks | `disposePathsOn` and `refreshPaths` timed either side of a column change | Re-taken on `3e04042`, screen unlocked: dispose **0 ms** (0–0), re-register **1 ms** (1–1), the reflow itself **5 ms** (3–9). Locked-screen floor, kept as history: dispose under 1 ms, re-register 1 ms (1–3), reflow 18 ms (4–52) |
| **(6)** 60 fps of `yes` at twelve panes | frame deltas over ten seconds | Re-taken on `3e04042`, screen unlocked: **taken**. 1,721 real animation-frame deltas over the flood, median **17 ms**, worst **855 ms**, **41.6%** under the 16.7 ms budget. The pumped-work floor underneath those frames was 11.5 ms median (7.0–13.5), 26.0 ms at worst. Locked-screen run, kept as history: **not taken**, no real frame was served at all; its pumped-work floor was 1 ms median, 32 ms at worst |
| **(7)** the header's click reaching its button | a real click on the chevron, then the terminal's selection | **passes**: `aria-expanded` went true to false and the selection stayed empty. **The subject was deleted on 2026-09-20** (R17): the header has no control any more, and this row is history rather than a re-takable measurement |

### (1) There is no blur to time

The brief asked for the frame cost of `backdrop-filter` on the glass panel while a build
streams underneath. Task 2 did not build the panel, and the reason was three refusals in the
tree at the time: `app.zones.dom.test.tsx` walks the terminal stack's ancestors for
`backdrop-filter` by name, and two files of the old system recorded that blur over a flat
background is invisible. What was behind the well was the old page colour, flat. Since spec
048 nothing in `ui/src` blurs a backdrop at all, which
`nothing_of_the_old_system_remains` in `design/tailwind-usage.test.ts` holds.

So the row is **not taken**, and the running window was asked to confirm the premise rather
than the premise being assumed: every one of the 16 ancestors of `[data-testid="pane-well"]`
answers `backdrop-filter: none`. Nothing is estimated here.

**And the panel is not going to be built**, which the owner decided on 2026-09-13, so this row
is not waiting for anything. `docs/DESIGN.md` carries the argument: the shell's own decision
that the well is the surface rather than a thing sitting on one, and the two places that say
blur over a flat background is invisible. The row stays rather than going, because a
measurement that was designed and then had nothing to measure is a fact about this product, and
the next person to propose a glass panel should meet it here before they write any of it.

### (2) Every decoration is visited on every frame, and that is the whole cost

`BufferDecorationRenderer._doRefreshDecorations` iterates `DecorationService.decorations` on
every rendered viewport change and calls `_refreshStyle` on each one, whether or not its row
is on screen. A decoration outside the viewport still has its element hidden and its
`onRender` fired. So the cost of a frame is a function of how many decorations exist, not of
how many are visible, and that is what makes a bound necessary rather than tidy.

The walk is timed by two probe decorations, one on the lowest line of the buffer and one on
the highest. `DecorationService` keeps them in a `SortedList` keyed on `marker.line`, so
those two are the first and last the loop visits, and the difference between their own
`onRender` callbacks is the walk. Nothing is patched.

**Five hundred Blocks of twenty rows, made by typing 500 real commands into a real shell**
(`seq 19 ; : <n>`, 6.9 seconds of typing), then a pass over the buffer so that every
decoration has an element, which is what a window somebody is looking at would have done as
the rows were printed.

| decoration elements | what they are | the walk, per frame | the whole frame | resident set |
|---|---|---|---|---|
| 2,988 | 500 headers, 500 accent bars, 1,986 row tints, 2 probes | **0.67** (0.57–0.70) | **0.92** (0.88–0.93) | 574,496 KiB |
| 4,988 | 2,000 more, registered as a tint is | **1.02** (0.97–1.25) | **1.25** (1.25–1.47) | 671,792 KiB |
| 7,988 | 5,000 more | **1.55** (1.50–1.70) | **1.83** (1.80–1.87) | 680,016 KiB |
| 12,988 | 10,000 more, which is the brief's figure | **29.78** (25.15–33.33) | **32.48** (26.98–35.53) | 801,232 KiB |

**Both caveats from the method bite hardest here.** Every figure in that table is a pumped
frame, so it is the JavaScript and the DOM writes a frame does and not what a visible window
would then composite: **a floor**. And the probe decorations that time the walk were
registered through the temporary `window.__tervinWell`, which is reverted, so this row
cannot be re-taken on the tree as committed without putting the hook back.

**The first three rows are a straight line and the fourth is a cliff.** Up to eight thousand
elements the walk costs about 0.2 microseconds each and the whole frame stays under two
milliseconds. At thirteen thousand it is thirty, which is two frames of a sixty hertz
display for the walk alone, and the cliff was in every one of the three runs that reached
it: 26.47 ms, then 30.18, then the 29.78 above, the first two spanning as wide as 2.88 to
50.52 and 26.90 to 68.28. That is the same order xterm's own tracker filed #4911 and #5176
at, and it is why `MAX_ROW_TINTS` exists.

**What the bound becomes: `MAX_ROW_TINTS` stays at 2,000.** It was set an order below the
range those bug reports name and with no measurement behind it; the measurement now says
the shipped value lands at 2,988 elements and 0.67 ms, comfortably inside a frame, and that
the number must not approach ten thousand. There is room to raise it to 5,000 tints if a
card's fill is ever worth two milliseconds of every frame, and there is no room at all above
that. The other bound in `blockcards.ts`, `MAX_CARDS`, is not what binds: 500 cards is 1,000
of the elements above and the tints are the other two thirds. **The brief for this task
called that bound `handles.cards`, and no such field exists**: `handles.marks` is the pane's
own index of Block markers, bounded at 500 in `TerminalPane.tsx`, which Command-Up and
Command-Down walk and which Task 2 deliberately kept apart from the card registry. It is not
what this row moves.

**One sentence in the product is now stale and this commit could not edit it.**
`MAX_ROW_TINTS`' own docblock in `ui/src/terminal/blockcards.ts` still reads "Nothing here
has been measured yet ... and Task 3's measurement (2) is what may move it". Measurement (2)
is above, and it settles the number rather than moving it. This task measures and does not
touch `ui/src`, so the correction is owed by the next commit that touches form A.

**Memory is `ps` rather than `performance.memory`, which this WKWebView does not expose.**
`js_heap_available` is false in the artefact and the row is the summed resident set of the
four processes a Tervin window is. Idle, before any of this, 346,016 KiB. With 500 Blocks
and 10,002 rows of scrollback under them, 566,672 KiB. **That 215 MiB is the scrollback and
the cards together and this measurement does not separate them**; what it does separate is
the marginal cost of a decoration, which the sweep puts between 2.7 and 48.6 KiB each
depending on where in the sweep it is read, with the allocator's own noise inside that
spread.

Two things in the artefact are worth reading beside the table. **The tint bound was reached
and did its job**: 500 Blocks asked for about 10,000 row tints and 1,986 were held, the
oldest cards keeping their headers and losing their fills, which is what `enforceBounds`
promises. And **500 header portals are mounted at once**: `headers` is 500 after the pass,
one React component per Block, which is a cost this measurement did not isolate either.

**Re-taken on `3e04042`, 2026-09-07, screen unlocked.** `screenIsLocked()` answered false,
`document.visibilityState` was `visible`, and an idle-second sampler collected 60 real
animation frames, so this reading is not a floor the way the one above is: the window was
being composited while it was taken. The instrument went back in (the same temporary
`window.__tervinWell`), five runs, then out again.

| decoration elements | the walk, per frame | the whole frame |
|---|---|---|
| 1,490 | **not taken**: the two probe decorations recorded 0 of 60 samples in every one of the five runs | **5.13 ms** (5.10–5.23) |
| 3,809 | **5.12 ms** (5.03–5.17) | **5.80 ms** (5.78–5.83) |
| 6,977 | **5.70 ms** (5.62–5.75) | **6.73 ms** (6.63–6.80) |
| 11,977 | **6.72 ms** (6.60–6.87) | **8.07 ms** (8.03–8.27) |

**The operating population itself came in lower this run: 1,490 elements against the
locked-screen run's 2,988 at the same nominal request.** Typing the same 500 `seq 19 ; :
<n>` commands took 10.19 s here against 6.9 s on the locked run, and the pane held fewer
materialised decorations by the time the pass and the probes ran. Nothing here explains
that gap; it is recorded because a reader comparing the two population counts should know
they are not the same experiment repeated, they are two runs whose own throughput differed.

**The walk cost more per element here, and the cliff did not reproduce.** At a similar
population the locked-screen floor showed a sharp jump, 5.70 ms at 7,988 elements to 29.78
ms at 12,988; this run's 6.72 ms at 11,977 elements is close to its own 5.70 ms at 6,977,
no jump. Whether that is because a genuinely compositing window schedules the walk
differently, or because this run's populations sit on the other side of whatever boundary
the cliff lives at, is not something this measurement can separate. **The floor's own
cliff claim is not overturned by one run that did not reach it**; it is recorded here as
what this run actually saw, beside the floor's three reproductions, not in place of them.

**The machine was not otherwise idle.** `tervin-preview`'s own long-running dev instance
and several unrelated background processes were active throughout, unlike the presumably
quiet overnight machine the floor was taken on. `uptime` immediately after this run read
load averages of 3.15, 4.57 and 9.41 on ten cores. That is offered as a fact about the
conditions, not as an explanation the numbers above have been checked against.

**This run's own operating point was not measured.** The 5.13 ms figure that could be taken
is **the whole of a pumped flush's callbacks**, and this sentence used to compare it to a
16.7 ms frame budget, which it may not be compared to: it is the callbacks' own work divided
by the batch count, with no paint and no compositing in it, and an unlocked screen does not
put them there. Reading (10) below states that vocabulary once for the whole document.

**Why it could not be taken is known**, and it is reading (10)'s finding: one of the two
probes never had an element, so it never fired, and the arithmetic that needs both ends of
the walk recorded nothing. The 5.13 ms figure beside it is untouched by that. **The walk at
this row's own operating point was taken on 2026-09-13 and is the block below**, which is
also where reading (10)'s own walk figure is reconciled with it, or rather is not.

### Taken again on 2026-09-13, at a pane that had finished draining

`9288c1d` gave this row a drain check and a probe readiness check, which is what stopped it
publishing a timing nothing had sampled. With `WALK_DRAIN_WAIT_MS` at ten seconds it then
refused four runs in five. The refusal was right and the bound was wrong: with the bound
raised out of the way, sixteen runs measured the drain of 500 Blocks of twenty rows at
**11.9 to 18.3 seconds**, every one of them over ten. The constant is sixty seconds now,
more than three times the slowest of those, and the comment at it in `well.e2e.ts` says what
it is a bound on and what a refusal means. These five runs are on that constant, and their
own drains took 12.8 to 15.6 seconds.

**The window each of them read.** `screenIsLocked()` false, `document.visibilityState`
visible, and 43 to 47 real animation frames in an idle second, read in every run **at the
walk** rather than only when the spec started: a screen that locks part way through changes
what the numbers are, and a later pass the same evening lost two runs to exactly that.
Load averages of 6.0 to 9.6 on ten cores, with other work on the machine throughout. Built
from `9288c1d` with the temporary `window.__tervinWell` back in, and out again afterwards.

**What this clock resolves, measured rather than assumed.** Every mean of small samples in
this document rests on the millisecond clamp, and until now the clamp was asserted. Two
hundred thousand reads of `performance.now()`, inside the same `browser.execute` that times
the probes, keeping the smallest difference between two reads that were not equal: **1 ms**,
in all one hundred measurements (five runs, four populations, five sampling runs each), to
the last floating-point digit. So a walk sample is a whole number of milliseconds and
nothing finer. **A figure with hundredths in it is a mean over many samples and never a
finer reading of one**, and whether such a mean is a duration or a count of boundaries
crossed depends entirely on what its samples were. That is what readings (9) and (10) turn
out to hang on.

| decoration elements | the walk, per frame | the whole flush, per frame |
|---|---|---|
| **1,978** (1,975 to 1,980), what a drained pane held | **5.15 ms** (3.87 to 5.48) | **5.57 ms** (4.08 to 5.92) |
| 3,978 | **5.95 ms** (4.13 to 6.22) | **6.47 ms** (4.62 to 6.63) |
| 6,978 | **6.53 ms** (4.32 to 7.22) | **6.98 ms** (4.68 to 7.72) |
| 11,978 | **8.12 ms** (5.65 to 8.53) | **8.55 ms** (6.07 to 9.05) |

Medians of the five runs with the range of the five beside them, each run's own figure being
the mean of its sixty samples. **The element count is published as the range it varied over
rather than as a property of "500 Blocks"**, because it is not one: it is what the pane had
materialised by the time the probes went on, and the same nominal workload has produced 832,
1,490, 1,978 and 2,988 on this machine. The second column is the whole of a pumped flush's
callbacks divided by sixty, in reading (8)'s vocabulary, and is not a frame cost.

**Every sample at that first population read between 3 ms and 8 ms, and none read 0 or 1.**
Of 1,500 of them: 112 read 3, 516 read 4, 510 read 5, 345 read 6, 16 read 7 and one read 8.
So 5.15 ms is a duration this clock resolved several times over rather than a count of how
often a walk shorter than a tick happened to cross one.

**The arrangement is not what the cost is a property of.** The same walk, on the same probes
and the same population, taken with a real animation frame between one flush and the next
instead of sixty flushes back to back: **5.70 ms** mean (5.42 to 5.97) across the five runs,
sixty real frames served in each and none of them timed out, against 5.15 ms (3.87 to 5.48)
for the flushes run together. Pumping the queue is not what makes this walk cost what it
costs. That is worth establishing because it is the obvious explanation for the
disagreement with reading (9) below, and it is not the right one.

**What those 1,978 elements are, which matters more than how many there are.** Every run's
census agreed within three:

| what the element is | how many |
|---|---|
| a card header: top layer, the pane's full width, one row | 500 |
| a card accent bar: one cell wide, as tall as its Block | 500 |
| no class, the pane's full width by one row | 490 to 493 |
| no class, one cell by one row | 483 to 485 |
| the two probes | 2 |

The first two are what form A registers per Block, and they are the two that do work in
their own `onRender`: a header adds a class, an accent writes a `data-status` attribute on
every frame. **The last two rows are accounted for by nothing the product indexes.** The
card registry reported 500 cards and **no row tints at all** in every run, and the path
index reported **no path spans** (read on three later runs of the same spec, which repeat
the census). The locked-screen run of 2026-08-28 counted its own population exactly, 500
headers, 500 accent bars, 1,986 row tints and 2 probes with nothing over. **That measurement
found the gap and did not diagnose it.** The section below is the diagnosis, taken on the
same spec a few hours later, and it changes what this row is a measurement of.

**What an element costs, and what the walk costs before any of them.** From 1,978 elements
to 11,978 the walk rose by about 3 ms, which is **0.28 microseconds an element** (0.05 to
0.45 across the five runs, a slope this run-to-run spread barely resolves). At that rate the
1,978 the pane holds are worth about half a millisecond of the 5.15, and the other four and
a half are not proportional to the count at all. **What is in them is the section below**:
the walk does not iterate elements, it iterates `DecorationService`'s own list, and on this
pane that list held 68,466 entries behind those 1,978 elements.

**`MAX_ROW_TINTS` stays at 2,000, and nothing in this run is evidence about the number
either way.** The bound rests on the locked-screen sweep above, where the cliff sat an order
above the shipped population. These runs held no row tints at all, which reads as the bound
never being reached and is the opposite: the attribution below found the bound reached and
reached again, 67,466 times, by cards asking for one tint per row of a card that spans the
buffer. What that says is about how the bound is enforced rather than about its value, and it
is written where the attribution is.

**What a refusal means now, observed rather than argued.** The machine's screen locked later
the same evening, and five more runs went through on a window WebKit was not painting:
`document.visibilityState` hidden and no animation frame in an idle second. All five refused
the row at the sixty second bound, each having parsed five or six writes in that minute and
holding 2,843 to 3,143 of the 10,002 lines a drained pane holds. So the bound separates the
two cases it was meant to: a healthy drain finishes inside a third of it, and a pane that has
stopped receiving is refused with what it had reached written beside the refusal.

**One difference between these five runs and the spec as committed**, stated because the
numbers were taken before it: the drain wait was one round trip then and is several now. A
`browser.execute` has thirty seconds before the driver kills it, and two of the hidden-window
runs were killed that way rather than refused, which is a red scenario with no row where a
bound is an honest refusal. The wait is sliced for that reason. It is the same bound over the
same evidence and it ends before the probes are installed, so it does not touch the walk.

### What the walk was walking, attributed entry by entry

Taken on 2026-09-13, on `b8d58ff` with the same temporary `window.__tervinWell` back in and
out again, one pane at 72 by 16, renderer pinned to `webgl`, screen unlocked
(`screenIsLocked()` false, `document.visibilityState` visible, 61 animation frames in an idle
second read at the start) and frames pumped by the harness, exactly as the block above. Three
runs whose drains finished in 14.2, 16.3 and 16.6 seconds. Load averages on ten cores ranged
from 3.0 to 22.8 across the sitting, and two earlier runs at the same settings were refused at
the drain bound with the pane still receiving, which is that load and not a different pane.
The attribution walks `DecorationService.decorations` and asks each entry whether anything
still owns it, reading the `isDisposed` a `Decoration` has because it extends
`DisposableStore`. It runs after the pass that makes the elements and before the two probes
go on, so the list the walk then iterates is this one and those two. **Every count below was
identical in all three runs**, to the entry.

| what the entry is | how many | has an element |
|---|---|---|
| a card header, live: full width, one row, top layer | 500 | 500, classed |
| a card accent bar, live: one cell wide, 21 to 10,001 rows tall | 500 | 500, classed |
| a row tint, **disposed**, its marker gone with a trimmed row | 66,487 | none |
| a row tint, **disposed**, its marker still alive | 492 | 492, no class |
| an accent bar one cell by one row, **disposed**, marker still alive | 485 | 485, no class |
| a header and an accent, **disposed**, holding a detached element | 2 | detached |
| the two walk probes | 2 | 2 |

**So the ownerless elements are elements of decorations the registry disposed**, 977 of them,
and the two groups match the earlier census exactly: 492 against "490 to 493" and 485 against
"483 to 485". They carry no class because the class a card's element wears is added by an
`onRender` listener and the emitter went with the disposal, so an element made after that
carries no owner's mark. Every element on the pane belongs to an entry on the list; nothing is
loose in the DOM.

**And the list is 68,466 entries, of which 1,000 are live.** The walk visits every one of
them on every rendered viewport change. **98.5% of what it visits is a decoration the product
has already disposed and xterm did not remove**, and the 1,978 elements this row was published
against are the small part of that list that has an element to style.

**Why they are still on the list, read off `@xterm/xterm@6.0.0` rather than argued.**
`DecorationService` keeps its decorations in a `SortedList` keyed on `marker.line`, and
`SortedList.delete` finds a value by binary search on that key. `Marker.dispose()` sets `line`
to `-1` before it fires `onDispose`, and the decoration's removal runs from that handler, so
the search looks for a key the list was never ordered by. A miss returns false,
`onDecorationRemoved` never fires, and the entry stays for the life of the terminal. A
stranded `-1` in the middle then breaks the search for the keys beside it, which is how the
misses spread. `ui/src/terminal/decorationservice.test.ts` holds both halves against a real
terminal: an erase strands entries, and a stuck entry whose marker is still alive is handed a
**fresh, class-less element** the next time its row is inside the viewport. That test fails
when xterm changes rather than when Tervin does, which is the event that would put this
paragraph back in question.

**What the leak costs, measured with the entries and without them.** Inside one run of the
spec, on one pane and one population: the walk was sampled, then every disposed entry was
taken off the list by surgery in the page (67,466 of them, and the 979 elements they were
holding), then sampled again. Three sampling runs of sixty frames on each side, and the two
figures are comparable to each other rather than to the five-run median the row publishes.

| the list | the walk, per frame |
|---|---|
| 68,468 entries as the pane reached them, probes included | **4.10 ms**, every sample between 3 ms and 7 ms |
| 1,002 entries, the live ones and the probes | **0.47 ms**, 94 of 180 samples read 0 ms and 86 read 1 |

**The dead entries are 3.63 ms of every frame at this population**, which is 89% of the walk,
and they are cheaper each than a live one because they have no element to style: 0.054
microseconds each against the 0.20 the same run measured by adding elements to the cleaned
list (2,002 elements 0.75 ms, 5,002 elements 1.28 ms, 10,002 elements 2.28 ms). The same walk
taken across sixty real animation frames on the cleaned list read 1.08 ms; the block above
reads 5.70 ms for that arrangement on the five-run sitting, which is another run rather than
this one's own before and after.

**Nothing bounds them.** `MAX_CARDS` and `MAX_ROW_TINTS` bound what is live, not what has ever
been registered, and every registration that is later disposed can strand. This pane stranded
67,466 of them while 500 commands were typed in 9.7 to 10.5 seconds and drained in 14.2 to
16.6, and a pane loses them only when it is closed.

**What a longer session costs was measured later the same day** and is the section after this
one. The two sentences that used to close this paragraph are withdrawn there rather than
here, because both were wrong in the same direction: the cost was guessed at as a steady
registration rate, and what it is is a step. A pane meets about 67,000 of these in its first
hundred Blocks and two per Block after that, and the row tints scrolling away are not what
strands them, because a scrollback trim removes its decoration correctly.

**Why this pane registered 67,466 row tints for 500 Blocks, which is the other half.** The
attribution read the cards too: 500 of them, every one `succeeded`, none re-anchored, and
their rows ran from 21 to 10,001 with a median of 5,021 in an arithmetic progression of
twenty. A card's rows are its end row minus its start row, so a progression of twenty rising
to the length of the buffer is every card starting on line 0 and ending on its own Block's
last row. **Why they all start there was not read off the markers**, and the candidate is the
one reading (10) already names: `block://started` crosses IPC ahead of the bytes the same
command wrote, the pane's queue of marked rows is empty, `TerminalPane` registers the marker
on the cursor, and on a pumped window the cursor is still the top of the buffer. A card is
one decoration per row, so a card that spans the buffer asks for the buffer. The registry then held **no row tints at all**, which is
`enforceBounds` doing what it says on an input it was not written for: a card asking for
10,001 tints puts the count over the bound, the loop drops the oldest card's tints and reaches
the asking card itself, and every card ends with none. **Both of those are findings about form
A rather than about this measurement**, and both were repaired on 2026-09-13, after this
reading and against it. The paragraph below is what they are now; the figures above stay as
they were taken, because a measurement is not amended by the fix that follows it.

**Both reproduced at `58acc65` before they were repaired, in jsdom against a real xterm**, so
neither is a description of a tree that had already moved on. Three `block://started` events
delivered to a mounted pane before any byte of their commands opened three cards all starting
on line 0, and one card asking for `MAX_ROW_TINTS + 500` rows beside three ordinary ones left
the registry holding zero row tints, the asking card's included. `61da748` carries the
anchoring fix and `db756ae` the bound's, each with the tests that fail without it.

**A start row nobody observed is no longer taken from the cursor.** `TerminalPane`'s started
handler may read the cursor as a Block's own first row in exactly one state: the shell has
finished drawing a prompt, the cursor is still on that prompt's row, no earlier Block has been
opened on that prompt, and no earlier start event is still owed its own mark. Anything else
draws no card, which is the rule this phase settled: a row that was not observed is not
invented, and a missing card is a gap a reader can see while a misplaced one is a confident
lie. `recordBlockStartRow` already refused to guess a row from the cursor at the mark, saying
that a guessed row is not one a header may be drawn over; the event path had been guessing,
and now it does not. The alternate screen keeps the marker it always had, because there what
the marker records is the buffer rather than a row, and it is the one fact a full-screen
Block's card rests on.
`draws_no_card_for_a_start_event_that_reached_the_pane_ahead_of_every_byte` and
`opens_one_card_on_a_prompt_row_and_draws_none_for_the_events_behind_it` in
`ui/src/components/terminal-blockcards.dom.test.tsx` hold it.

**And the bound now serves the card it is evicting for.** A card takes at most `MAX_ROW_TINTS`
rows of fill, and the eviction loop never reaches the card whose registration brought it
there. Serving nobody was the one outcome worth ruling out: the old loop walked from the
oldest card, took the fill off every card on screen, arrived at the asking card and took that
too, which is the zero the attribution read. A Block longer than the whole budget is one no
policy can fill whole, so what it gets is the budget, from its own first row, and the card
says where its fill stops rather than leaving a body that looks unlike its neighbours' with
nothing said about it. `fills_a_card_that_asks_for_more_than_the_whole_budget_up_to_the_budget_and_no_further`
in `ui/src/terminal/blockcards.test.ts` holds the numbers and
`says_how_far_a_blocks_fill_reached_when_the_row_limit_stopped_it_short` in
`ui/src/terminal/blockheader.dom.test.tsx` holds the sentence.

**What this does not do is make the leak above smaller.** A pane that draws fewer cards
strands fewer entries only in proportion, and the step this section measures is 67,000 entries
in the first hundred Blocks whatever a card's rows are: the two per Block in the steady state
are the header and the accent bar, which every card has. The population this workload produces
would be different now, and nobody has re-measured it.

**What this row therefore reports.** Not the cost of drawing 500 Blocks. It is the cost of one
frame's walk over a list that this pane had filled with 67,466 disposed entries, of which the
product's own live decorations are 1,000. The elements counted 1,977 before the probes and
1,979 with them, inside the 1,975 to 1,980 the row publishes, and of those **1,002 are the
product's cards and the probes, and 977 are elements of decorations nothing owns**. The
figures stay as they were taken; what changes is the sentence beside them.

### What the leak is a function of, and what a pane can do about it

The block above ends on "nothing bounds them" and on "what a longer session costs has not
been measured". Both sentences are answered here, by a sitting on 2026-09-13 that sampled
the list while a pane was being used instead of reading it once at the end. Same commit,
`24aea79`, same temporary `window.__tervinWell` back in and out again, one pane at 72 by 16,
renderer pinned to `webgl`, screen unlocked and `document.visibilityState` visible in every
run. The scenarios are a scratch spec that is not in the tree, for the same reason the hook
is not: `tests/e2e/leak.e2e.ts`, four runs of five hundred `seq 19 ; : <n>` Blocks on a
fresh pane, differing only in how the commands were delivered. The xterm level cases beside
them were taken under jsdom against a real `Terminal`, which is where
`ui/src/terminal/decorationservice.test.ts` already reads this behaviour.

**The accumulation is per Block, and almost all of it arrives in the first hundred.** The
curve, from the run driven exactly as the block above drives it, chunks of twenty five
commands, on the window's own frames:

| Blocks | lines in the buffer | entries on the list | of them disposed |
|---|---|---|---|
| 25 | 500 | 3,895 | 1,959 |
| 50 | 1,000 | 17,817 | 15,733 |
| 75 | 1,500 | 42,329 | 40,676 |
| 90 | 1,780 | 56,378 | 54,417 |
| 106 | 2,101 | 67,384 | 67,172 |
| 500 | 5,741 | 68,112 | 67,536 |
| 500, drained | 10,000 | 68,964 | 67,964 |

**Then it is two entries per Block, and nothing per line.** Over the four hundred Blocks
after the step, one run read 66,526 disposed entries at Block 100 and 67,328 at Block 500,
which is 2.0 a Block; another read exactly 100 more per 50 Blocks. **Both of the two still
have live markers**, which is the half that matters: the count of disposed entries whose
marker is alive went from 181 to 981 across the same four hundred Blocks, 800 of the 802. A
live marker means xterm did not start that disposal, so those two a Block are decorations the
registry disposed *itself*, decoration first, which is the order that works on a clean list
and which missed here on a list already holding sixty seven thousand `-1` keys. And a line of
output inside
a Block costs nothing at all: one Block of **200,001 lines** left the list holding **four**
entries, two of them disposed.

**The population reproduces on every arrangement tried.** Disposed entries at five hundred
Blocks: 67,964 on the window's own frames in chunks of twenty five; 67,545 one command at a
time; 67,328 one command at a time with Return sent as its own keystroke; 67,266 at the 402
Blocks a pumped run had reached after 95 seconds. So the 67,466 the attribution published is
what this workload does, and the harness's pumped frames are not what produces it.

**One run of the five did not leak and this document cannot say why.** The same five hundred
commands, on a pane that had already run a 200,000 line flood and a `clear` before them, left
**2** disposed entries on a list of 2,997, with the cards and the tints correct the whole way
through, 500 cards and 1,995 tints. Everything about the other four says the pane's history
before the first Block decides whether the step happens. Nothing here establishes which part
of that history, and the difference is large enough that it is written down rather than
smoothed over.

**What the product can do about it, tried rather than argued.** Four routes, each measured
against a real terminal:

- **Dispose our decoration before its marker dies, on the paths we control.** This is
  already what `disposeTints`, `disposeCard` and `setRows` do, and it is measured to work:
  eighty of eighty entries removed when the decoration goes first and the marker second. It
  is also why the 200,001 line flood costs two entries rather than two hundred thousand.
  There is nothing further to recover on those paths, and the two per Block above is this
  same correct call failing on a list that is already polluted.
- **Retire a tint before its row reaches the trim edge.** Recovers nothing, because there is
  nothing there to recover: a scrollback trim takes one line at a time, and a one line trim
  removes the entry correctly. Measured twice, at 80 decorations trimmed over 200 lines and
  at 6,000 tints registered across 6,000 lines of output, and both left **zero** disposed
  entries on the list. **The attribution above calls its largest row "its marker gone with a
  trimmed row", and the trim half of that is withdrawn**: what it read was
  `marker.isDisposed`, and which of the several things that dispose a marker had done it was
  an interpretation rather than an observation. What actually strands is the bulk paths: an
  erase (`\x1b[2J`, 16 of 80), a line delete inside a scroll region (`CSI M`, 6 of 80), and
  the multi line trim a reflow fires (38 of 80, trimming 39 rows at once).
- **Anchor a tint where a trim will not take it.** Not available. A `backgroundColor`
  decoration colours its marker's own row and no other, whatever its height: a decoration of
  height 20 answers `getDecorationsAtCell` on its own line and not on the next one. A tint
  has to be on the row it tints.
- **Register fewer decorations per Block.** Lowers the population and not the rate. The two
  a Block leaks in the steady state are the header and the accent bar, which are the two a
  card cannot be drawn without.

**And nothing in xterm's public surface removes an entry once its marker is gone.** Tried in
turn against a list holding sixteen stranded entries, reading the list after each: more rows
written, a column change and back, an alternate screen round trip, `scrollback` set to 0 and
back, `term.clear()`, a forced `term.refresh()`. All sixteen survived all six.
`term.reset()` clears them and takes the buffer and the scrollback with it, which is not a
repair a pane can offer. `docs/research/xterm-decoration-disposal.md` is the upstream report,
with the two lines that cause it and a reproduction that needs none of this product.

**So the cost as a function of a pane's lifetime is a step and then a crawl.** About 67,000
entries in the first hundred Blocks, which is a few seconds of a pane that is being used,
and then two per command for as long as the pane is open. On the slope this row measured for
a disposed entry, 0.054 microseconds each, the step is worth about 3.6 ms of every frame and
a further ten thousand commands would add about 1.1 ms. Those last two figures are
arithmetic on a slope this row already published and not a fifth reading. **The shape is the
one that matters for the choice: this is not a leak that takes a week of uptime to matter,
and it is also not one that keeps getting worse at the rate it starts with.** A pane meets
nearly all of it in its first minute, and then carries it until it is closed.

### (3) The tint is a cell colour, and transparency does not move it

Two frames of the same screen, in `tests/e2e/baselines/well/`. They are evidence and not
baselines: nothing compares them and no run goes red because one changed. The README beside
them says so.

- `tint-as-a-cell-colour.png`, form A as built.
- `tint-behind-a-transparent-canvas.png`, the same screen with `allowTransparency` turned
  on, the theme's background carrying an alpha byte (`#0D0E1480`), and the card's decoration
  elements pushed behind the canvas at `z-index: -1`.

**As shipped, the fill reaches the screen exactly.** A pixel inside a tinted row, at a
column holding no glyph, reads `#12131A`, which was the old system's card colour for the well to the byte. The
override is resolved per cell inside the renderer, under the glyphs, which is what the row
asked about and the answer is yes.

**Turning transparency on does not put a decoration element behind the glyphs.** The same
pixel still reads `#12131A` afterwards, unchanged, while a pixel *below* the card moves from
`#0D0E14` to `#0C0C11`. So what the option bought is the canvas compositing over the page
behind it, and what it did not buy is the underlay: a cell carrying a `backgroundColor`
override is painted opaque whatever the theme's alpha says, so it covers the element under
it. `.xterm` and `.xterm-screen` both compute to `rgba(0, 0, 0, 0)`, so an opaque ancestor
background is not the explanation; the canvas is, at `z-index: 2` over an element at `-1`.
87.4% of the crop's pixels differ between the two frames, all of it that darkening.

**What the texture atlas did to the glyph edges is not answered here.** The two frames
differ almost everywhere, so a count cannot separate a re-rasterised glyph edge from a
canvas that darkened; reading it needs a per-glyph comparison nobody has taken. What can be
said is that the pane kept drawing and no glyph was lost.

### (4) Under the header: three answers and one that is not

The header is drawn over a real row of a real terminal, which is what makes these questions
worth asking at all.

- **Copy of the prompt row: passed here, on a finding that has since been repaired.** The
  buffer still holds everything: line 0 reads `tervin % printf 'under the header\n'`, line 1
  reads `under the header`. But the card's own first row was line **2**, which holds the
  *next* prompt, so selecting the card's row copied `tervin % ` and not the command. The
  marker the `block://started` handler registered landed after the command's output rather
  than on its prompt row, because the shell's whole exchange arrives in one PTY read and the
  `term.write("", cb)` the marker is registered inside runs after all of it. **The header was
  drawn at the end of the Block rather than at its start**, which is what the pictures in
  `tests/e2e/baselines/well/` show. That was a defect in form A rather than in the
  measurement and it is not this tree's behaviour: `905d3ca`, on 2026-09-07, moved the row
  off the cursor and onto the queue the shell's own `133;C` fills, and
  `opens_on_the_prompt_row_when_the_whole_block_is_written_before_the_event` in
  `ui/src/components/terminal-blockcards.dom.test.tsx` drives this exact arrangement, one
  PTY read and an event behind all of it, and reads the card's first row back off the buffer.
  The reading stays as it was taken; the bullet no longer says a repaired defect is current,
  and the two items below that rest on it say the same.
- **Search: passes.** ⌘F, the output's own text typed into the field, and the overlay
  answered `match`. Text under an opaque header is still found.
- **The IME composition view is covered.** It is present and active where an IME would draw
  it, at `z-index: 1`, on the same row as the header, which is at `z-index: 7` and opaque
  across the full width. So what is being composed is painted over. In the run before this
  one the marker landed a row earlier and the two did not overlap, which is the same defect
  as the first item seen from another side. **Which way round it falls on a repaired tree
  has not been re-taken**, and the two rows differ by exactly the row the fix above moved
  the header to, so this item is the one in (4) most likely to read the other way now.
- **The selection drag is not taken.** The scenario dispatches a mouse press and two moves
  at whatever `document.elementFromPoint` answers over the header row, and reads
  `term.getSelection()` afterwards: it read empty. **The control says the instrument is at
  fault rather than the header**: the identical drag two rows higher, where no header is
  drawn, also selected nothing. Synthetic mouse events do not make a selection in this
  WebView, so this row needs a real pointer and has not had one.

What the run *can* say about the pointer is that the split is in force:
`document.elementFromPoint` over the middle of the header row answers a bottom-layer
decoration element rather than the header, so the header slot's `pointer-events: none` is
doing what it was written to do, and over the chevron it answers the SVG inside the button,
whose computed `pointer-events` is `auto`.

### (5) A column change costs the reflow, not the paths

Taken with the 500 Blocks of row 2 still in the buffer, 10,016 lines, 491 cards and 3,012
decoration elements, and 45 path spans on the rows in view. Five column changes, alternating
one narrower and one wider.

| | method | reading |
|---|---|---|
| disposing every path span | `disposePathsOn`, timed either side | **under 1 ms** (0–0) |
| re-registering them | `refreshPaths`, timed either side | **1 ms** (1–3) |
| the column change itself | `term.resize(cols ± 1, rows)`, timed either side | **18 ms** (4–52) |

These three are pumped-frame figures like the rest, and the same two caveats hold: each is a
floor rather than the whole cost, and all three were timed by calling `disposePathsOn`,
`refreshPaths` and `pathSpansOn` through the temporary `window.__tervinWell` that this
commit reverts, so re-taking the row means putting the hook back.

**The path decorations are not the cost of a resize; xterm's reflow of ten thousand lines
is.** The pane's own reaction to `onResize` is `disposePathsOn`, which did not reach a
millisecond over 45 spans, and the next frame's `refreshPaths` re-derived them from the new
line text in one. The reflow beside it is one to two orders larger and belongs to the
terminal rather than to form A.

One property of the matcher is worth recording because a first run of this scenario
registered nothing at all: **a bare relative path is not coloured**. `./src/a1.rs` is a
span and `src/a1.rs` is not, because `findLinks` does not match one, which is deliberate and
is what makes what is cyan exactly what is clickable.

**Re-taken on `3e04042`, 2026-09-07, screen unlocked.** Same method, five column changes
alternating narrower and wider, with 500 Blocks and 10,016 lines in the buffer. `screenIsLocked()`
answered false and the idle-second sampler again collected 60 real frames.

| | reading | locked-screen floor, kept as history |
|---|---|---|
| disposing every path span | **0 ms** (0–0) | under 1 ms (0–0) |
| re-registering them | **1 ms** (1–1) | 1 ms (1–3) |
| the column change itself | **5 ms** (3–9) | 18 ms (4–52) |

**The reflow came in lower and tighter here, the opposite direction from row 2's walk.**
5 ms against 18 ms median, and a 3-to-9 range against 4-to-52. This run's population held
45 path spans both before and after every resize in all five runs, so the span count is
not what moved; the reflow itself did. Between this row's improvement and row 2's
worsening, the two do not tell one story about a painting window costing more or less
than a pumped one; they are two different pieces of work, and each is reported as it was
measured rather than folded into a single direction.

### (6) A frame rate, on the run that could take one

The row asked for the fraction of frame deltas under 16.7 ms across ten seconds of `yes` in
twelve panes. On the locked-screen run this was **not taken**: a hidden window is served no
animation frame, so there were no deltas to take a fraction of, and a number computed from
the harness's own pumping would have been a property of the harness rather than of Tervin.

**Re-taken on `3e04042`, 2026-09-07, screen unlocked, this row is taken.** `screenIsLocked()`
answered false, `document.visibilityState` was `visible` throughout, and `startRealFrames`
collected real `requestAnimationFrame` timestamps across the whole flood rather than the
harness's own pumped queue. Twelve panes, each running `yes tervin | head -n 100000` five
times, with the real sampler running the entire time and forty pumped frames per flood taken
alongside it so the pumped-work floor is still reported beside the real one.

| | this run, screen unlocked | locked-screen run, kept as history |
|---|---|---|
| real animation frames collected | **1,721** | 0 |
| real frame delta, median | **17 ms** | not taken |
| real frame delta, worst | **855 ms** | not taken |
| fraction of real deltas under 16.7 ms | **41.6%** | not taken |
| pumped-work floor, median | 11.5 ms (7.0–13.5) | 1 ms (0–16 across runs) |
| pumped-work floor, worst | 26.0 ms | 32 ms |

**A frame rate exists now, and it says the flood mostly does not hold the budget.**
Fewer than half of the 1,721 real deltas landed under 16.7 ms, the median delta of 17 ms is
itself right at the edge of it, and the worst single delta was 855 ms, half a second beyond
the ten-second window's own duration. That worst figure is one delta out of 1,721 and this
measurement does not say what produced it; it is reported because a median alone would
hide it.

**The pumped-work floor moved too, and not in the direction that explains the real
numbers on its own.** 11.5 ms median here against 1 ms on the locked run is roughly a
tenfold increase in the JavaScript and DOM work a frame does under the same nominal load,
on a machine that (see row 2's own note) was not idle the way the locked one was assumed to
be. The real median of 17 ms is close to the pumped-work median of 11.5 ms plus the 16.7 ms
budget's own neighbourhood, which is consistent with the compositing pass this section's
method paragraph always said was missing from the floor, but this measurement was not
built to separate the two costs and does not claim to.

**Two facts about the pane are findings rather than method, and held on both runs.** A
flush of the queue runs *every* pane's pending render, so a pumped frame here is all twelve
terminals' rendering rather than one. And after 100,000 lines per pane, the measured pane
held **no cards at all** in both runs: the `yes` output pushed all 10,000 scrollback rows
past its Blocks, xterm disposed their markers, and the registry let every card go, which is
exactly what `openCard`'s `start.onDispose` is for.

The locked-screen floor, kept as history: of forty pumped frames per run, 2 to 15 carried
any work at all, with the rest finding an empty queue; the resident set went from 1,019,712
KiB idle to 1,419,632 KiB flooding, across the same four processes. This run's own resident
set went from 1,457,088 KiB idle to 2,262,992 KiB flooding, which is higher at both ends
than the locked run's and is read alongside the load-average note at row 2 rather than as
a separate finding.

### (7) The chevron takes the click and the terminal keeps its selection

> **The control this measured is not in the tree.** It was deleted on 2026-09-20 under R17
> in `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md`, and its scenario went with it,
> so this row cannot be re-taken. Everything below is what was read on the build that had the
> chevron, kept for the same reason form B's numbers are kept: a measurement whose subject has
> been deleted is worse than no measurement unless the deletion is written down beside it.

A real WebDriver click on the header's collapse control, which was then the one interactive
element in the row. `aria-expanded` went from `true` to `false` and back on the second
click, `term.getSelection()` was empty before and after, and `document.elementFromPoint` at
the middle of the control answers the SVG inside the button rather than anything behind it.
**Passed.**

One observation beside it: no curtain element existed after the collapse, because the Block
was one row tall. `refreshCurtain` drew nothing for a Block that is only its own row, which
was correct, and the Block was one row tall because of the marker defect (4) records.

**What the deletion does to the claim this row was making.** The question was whether a
control drawn over a live terminal row could take a click without eating the drag beside it,
and the answer was yes. The card has no control at all now, so the question has no subject
and the stronger property holds by construction: `pointer-events: none` on the header slot
with nothing turning it back on. That was asserted over the old stylesheet as text rather
than in a window; the rule is `.block-card-header-slot` in `ui/src/design/tervin/cards.css`
now, and **no e2e run has been taken
against the header since the control went.**

### The three readings `9f49c92` left unmeasured

`9f49c92` made a card whose first row has been trimmed re-anchor to the buffer's first
retained row, coalesced to one `requestAnimationFrame` per card, and gave every finished
card one marker on its last row so it can shrink as well as grow. The coalescing's bound was
asserted in jsdom by counting `registerDecoration` calls, and neither it nor the extra
marker had been read in a window. These are those readings, numbered on from the seven
above, and the third of them is the reason row (2) could not take a walk-only sample at its
own operating point.

**How they were measured.** `pnpm e2e:build`, then the `--features e2e` binary launched
directly with a throwaway `HOME` and `TAURI_WEBDRIVER_PORT` and driven over raw W3C
WebDriver, exactly as the two method paragraphs above describe. Apple Silicon, macOS 26.6.2,
Darwin 25.6.0; dev profile, optimized with debuginfo, not `--release`. `@xterm/xterm@6.0.0`.
Built from `1e6f8e2`, on 2026-09-13. The pane's renderer was pinned to `webgl` and the pin
was cleared afterwards. One pane, 72 columns by 16 rows. Medians of five with the range
beside them, milliseconds.

**The screen was unlocked and no frame queue was installed**, which is the difference from
every row above. `screenIsLocked()` answered false, `document.visibilityState` was
`visible`, and an idle-second sampler collected 60 to 61 real animation frames on each of
the runs.
`scheduleReanchor` hangs off `requestAnimationFrame`, so a shimmed one would have been
measuring the harness rather than the product.

**Two quantities are kept apart here and they are not interchangeable, which is the
distinction every figure below is labelled against.** `installFrameQueue` replaces
`window.requestAnimationFrame` with a queue and `sampleFrames` flushes sixty batches of
callbacks inside one round trip and divides the elapsed JavaScript time by sixty. **What
that measures is the callbacks' own work.** It contains no paint and no compositing, an
unlocked screen does not add either to it, and a number taken that way may not be compared
against a 16.7 ms frame budget or called a frame cost. A **frame delta** is the other
quantity: the gap between two frames WebKit actually served, which is the only figure here
that a budget applies to, and it is what row (6) above reports. Every frame column in
readings (8) and (9) is a real frame delta, because no queue was installed for them. Reading
(10) is the one that uses the pumped queue, because reproducing row (2)'s failure needed row
(2)'s instrument, and it publishes no timing from it at all.

**The machine was not idle.** `uptime` either side of each run read one-minute load
averages between 5.2 and 8.5 on ten cores, with another worktree's work running throughout.
That is a fact about the conditions rather than an explanation the numbers have been
checked against.

**The instrument is not in the tree.** `TerminalPane.tsx` carried the temporary
`window.__tervinWell` again, and `blockcards.ts` carried two `performance.now()` marks
around `reanchorCard` inside its frame callback, plus a switch that takes every end marker
off a terminal. All of it was reverted before this commit, and the spec run against the
reverted tree records its rows as not taken and names the hook, which is the honest failure
rather than a green run that measured nothing.

#### (8) The chase costs about a fiftieth of a millisecond, and at short Blocks it never runs

Per run: the pane cleared through the product's own `clearPane`, then twenty commands of
`seq 399` (400 rows each, 8,000 rows) while the buffer is below the 10,016 lines it holds,
so nothing is trimmed and no card can re-anchor; then ten more, unmeasured, to carry it past
that ceiling; then the same twenty commands again, trimming throughout. The two measured
arms are the same commands at the same rate on either side of the bound.

| | control, nothing trims | trimming throughout |
|---|---|---|
| re-anchors in the arm | **0**, in every one of five runs | 27 to 32 |
| re-anchors per second | 0 | **46.0** (34.3 to 47.6) |
| re-anchors per real frame | 0 | **0.79** (0.59 to 0.88) |
| real frame delta, median | **16.5 ms** (16 to 17) | **18 ms** (17 to 19.5) |
| fraction of deltas under 16.7 ms | **47.4%**, 99 of 209 | **39.0%**, 76 of 195 |
| worst single delta | 36 ms | 47 ms |
| cards, tints, buffer at the end | 20, 1,607, 8,001 | 25, 1,607, 10,016 |

**One re-anchor a frame is what the bound promises and what the window did.** 0.79 of a
real frame at the median here, and an earlier run of the same spec on the same day read 0.92
to 1.30. A figure above one is not the bound failing: the coalescing is one re-anchor per
card per frame, so a frame in which a second card's own first row was trimmed carries two.

**A re-anchor costs less than this clock can see.** Of 145 timed re-anchors, **142 read
0 ms and 3 read 1 ms**; `performance.now()` in this WKWebView is clamped to a millisecond,
which row 2's re-take of 2026-09-13 measured rather than assumed, so the mean over the whole
sample is the estimator it allows and that is **0.021 ms**. That is the marks around
`reanchorCard` inside its own frame callback, so it is the re-anchor's JavaScript and DOM
work and nothing else: no paint, no compositing, and not a frame cost. At 46 a second, the
chase adds about **1 ms of that work in every 1,000 ms of wall clock**. **Yes, one re-anchor
a frame is cheap enough during a burst**, and the reading that says so is the mean rather
than any single sample.

**What 0.021 ms is, said exactly**, because the same shape of figure is disputed two
readings below: it is 3 in 145, which is the fraction of re-anchors that crossed a
millisecond boundary. **It is a count of boundaries and not a measured duration**, and it
becomes a duration only if a re-anchor's start is placed uniformly against the clock's tick,
which nothing here checked. What the sample supports without that assumption is the weaker
and still sufficient claim: **a re-anchor is under a millisecond, and 142 times in 145 the
clock could not see it at all.** The row is kept on that basis rather than removed, because
the question it was asked was whether one re-anchor a frame is affordable, and "under a
millisecond, usually unmeasurable" answers it.

**What it does not say is that the difference between the two arms is the chase.** The
trimming arm lost about eight points of its frames under budget and gained 1.5 ms of median
delta, and everything else a trim does is in that too: markers disposed, decorations
removed, `enforceBounds` run, cards dropped whole. At 0.021 ms of work each and 46 a second,
the chase is about 0.02 ms of work in a frame that is 18 ms long, which is three orders
below the 1.5 ms the median moved. The chase is not what moved it, and this measurement does
not say what did.

**The card being re-anchored never has tints, and that is the steady state rather than the
scenario.** `enforceBounds` drops tints oldest first, and the card whose first row a trim
reaches is the oldest one there is. So a re-anchor re-registers a header and an accent bar
and nothing else, at any workload. A reading of the expensive case, a re-anchor that also
re-registers hundreds of row tints, cannot be taken from the product because the product
cannot reach it.

**At 500 Blocks of 20 rows the re-anchor path does not run at all.** The first run of this
spec used row 2's own population, and recorded **zero re-anchors in both arms of all five
runs**, with 500 cards, 2,000 tints and 10,016 lines in the buffer. The reason is
arithmetic rather than a defect: 500 cards of 20 rows are exactly the rows the scrollback
holds, so the 501st Block opening evicts the oldest card whole through `MAX_CARDS` before a
trim can reach the row that card starts on. **The chase only exists for Blocks longer than
`scrollback / MAX_CARDS`, which is about twenty rows**, and that is why the arms above print
four hundred.

#### (9) The 500 end markers do not move the walk, and `ps` cannot see them

Five hundred Blocks of twenty rows, which is `MAX_CARDS` itself, then the walk timed by the
two probe decorations row (2) uses and the resident set read five times 400 ms apart. The
"without" arm is the same population of the same run with every end marker taken off,
through a switch in the instrument rather than a build of `9f49c92~1`, so nothing but the
markers differs between the two arms. Both resident-set readings are taken a sampling run
away from the work that made the population, because five reads taken immediately after it
spanned 21 MiB while the same five taken later spanned 288 KiB.

| | with the 500 end markers | without them |
|---|---|---|
| cards | 500 | 500 |
| markers on the buffer | 2,904 | 2,406 |
| decoration elements | 832 | 837 |
| the walk, mean of the pooled samples | **0.495 ms**, over 299 | **0.483 ms**, over 298 |
| the walk, per-sample readings | 151 read 0 ms, 148 read 1 | 154 read 0 ms, 144 read 1 |
| the walk, median of five runs | 0.5 (0 to 1) | 0 (0 to 1) |
| real frame delta, median | 17 ms (17 to 17) | 17 ms (17 to 17) |
| resident set, median of five | **787,904 KiB** (787,392 to 788,304) | **796,592 KiB** (796,208 to 796,704) |

**What the walk row is, said exactly.** Every one of those 299 samples read either 0 ms or
1 ms on a clock since measured to tick once a millisecond, so **0.495 is the fraction of
walks that crossed a tick and not a duration the clock returned**. What it supports is
that the walk here was **under a millisecond**; calling it 0.495 ms as well needs the
walk's start to fall uniformly against the tick, which nothing checked. The row is kept on
the first reading, which is the one the comparison beside it needs. Row 2's own re-take of
2026-09-13 walked a population of 1,978 elements on the same instrument and read 3 to 8 ms
per sample there, and the two cannot be reconciled; reading (10) below is where that is
set out.

**The difference is 0.012 ms of walk and minus 8,688 KiB of resident set**, and neither is a
measurement of the markers. The walk difference is about a hundredth of the millisecond
those samples are quantised to, which is finer than the mean over three hundred of them can
resolve. The memory difference has the wrong sign, since dropping five hundred
markers cannot raise a resident set, and an earlier run of the same scenario read it the
other way round, 998,144 KiB with against 979,184 KiB without. Across the two runs the sign
flips and the magnitude is between 8 and 19 MiB, which is what the process does on its own
over the seconds between the two arms.

**The walk cannot move, and the mechanism says why before the numbers do.**
`BufferDecorationRenderer._doRefreshDecorations` iterates
`DecorationService.decorations`, and a marker is not a decoration: the end markers are in
`Buffer.markers` and are never visited by that loop. The reading is published because the
row asked for it, and it agrees with the mechanism rather than establishing it.

**Where 500 markers do cost something is not priced here.** `Buffer.addMarker` registers
three listeners per marker on the buffer's own trim, insert and delete emitters, and
`CircularList` fires the trim one once per line trimmed, so five hundred more markers are
five hundred more calls per trimmed line. Nothing above measures that, and nothing above
should be read as saying it is free.

#### (10) The probes recorded nothing because one of the two never had an element

Row (2)'s re-take recorded 0 of 60 samples in every one of five runs at the shipped
population and could not say why. **It is the high probe, and it never fires because it
never gets an element.**

`BufferDecorationRenderer._refreshStyle` creates a decoration's element only while the
marker's row is inside the viewport, and for a row outside it fires `onRender` **only if the
element already exists**. The low probe is registered on line 0 with the viewport parked
there and nothing writing, so the next frame makes its element and it fires on every walk
afterwards. The high probe is registered on the cursor's row, and on a window whose frames
the harness pumps the pane is still draining when that happens: the shell's Block records
arrive over IPC long before the bytes reach xterm, so the cursor and the viewport move past
the probe's row before the flush that would have made its element. It then has no element
for the rest of the run, and a walk with only one of its two ends firing records nothing.

The evidence, on the same arrangement as row (2) with the probes asked what they are rather
than only what they timed:

| | the run that failed | two runs that did not |
|---|---|---|
| low probe fires, per 60 frames | 61 | 60 or 61 |
| high probe fires, per 60 frames | **0** | 60 or 61 |
| high probe's `element` | **absent**, at every read | present |
| order of the first twenty fires | `llllllllllllllllllll` | `lhlhlhlhlhlhlhlhlhlh` |
| walk samples recorded | **0**, in all five sweeps | 59 to 61 per sweep |
| buffer length at the low, then high, install | 6,763, then 6,923 | 5,884 then 5,884; 1,883 then 1,883 |

The last row is the whole cause in one line: the run that failed installed its two probes
160 lines apart in a buffer that was still growing, and the two that did not installed both
in a buffer that had stopped. **It reproduces one run in three**, which is consistent with a
race rather than with a property of the population, and it is also why row (2)'s later sweep
steps recorded normally: `createElements` walks the viewport from the top of the buffer to
the bottom, which passes over the high probe's row and makes its element.

**A walk at a population of 832 elements, taken on real frames.** With both probes firing,
over 500 Blocks that had materialised 832 decoration elements, the walk is **0.495 ms**, the
mean over 299 samples, of which 151 read 0 ms and 148 read 1 on a clock since measured to
tick once a millisecond. That is the "with" arm of reading (9) above and its full range is
there. **It is the time xterm spent between the two ends of its own decoration loop**, which
is work inside a frame and not a frame cost. It is not comparable with row (2)'s 5.13 ms,
which is the whole of a pumped flush's callbacks rather than the walk alone, and it is not
comparable with the 17 ms beside it in reading (9), which is a real frame delta.

This paragraph used to call 832 elements "the shipped population" and to offer this figure
as the answer row (2) was missing. **Both claims are withdrawn.** The population a *drained*
pane holds was measured on 2026-09-13 at 1,975 to 1,980 elements over five runs, and this
run's pane was never shown to have drained, because the check that shows it did not exist
until `9288c1d`.

**These two readings cannot be reconciled, and this is what was ruled out.** Row 2's
2026-09-13 runs read **5.15 ms** (3.87 to 5.48) at 1,978 elements with every sample between
3 ms and 8 ms; this reading is **under a millisecond** at 832, with every sample 0 or 1. The
clock is not the difference: it ticks once a millisecond for both, measured, so one figure
is a boundary count and the other is a duration, and the two published numbers still differ
by about a factor of ten once that is said. The element count is not the difference either:
832 against 1,978 is 2.4 times, and the marginal cost measured across row 2's own sweep,
0.28 microseconds an element (0.05 to 0.45 across its five runs), makes those extra 1,146
decorations worth about a third of a millisecond against the four and a half that separate
the two. The arrangement is not the difference: the same
walk taken across real animation frames read 5.70 ms, which is the pumped figure. **What is
left is the composition of the population, and that is where the record runs out.** These
832 elements were never broken down by kind, and the spec that took them is not in the tree;
what can be said is that they cannot have included the 500 header slots and 500 accent bars
row 2's runs counted, because that is more elements than this run had.

**So the two are published as unreconciled.** They are not averaged, and neither is
withdrawn as wrong. **For the cost of the walk at a drained pane, row 2's 2026-09-13 block
is the reading to use**, because it records the tick of its own clock, the value of every
sample, the composition of what it walked, the drain state of the pane it walked on, and it
was checked against real animation frames as well as pumped flushes. This reading stays as
what it can support on its own record: a sub-millisecond walk over a population of 832
elements that nobody described.

**What the attribution above does to that paragraph, written here because it was the one
sentence left standing.** "The composition of the population" turned out to be the answer,
and it is not the elements: row 2's pane carried 67,466 disposed decorations on the list the
walk iterates, worth 3.63 ms of its 4.10 ms when they were taken off and the walk re-sampled.
A list cleaned of them reads 0.47 ms at 1,002 entries, which is the register this reading is
in. **That is a mechanism the two figures are consistent with and not a reconciliation of
them**: the 832-element run's list was never counted, the spec that took it is not in the
tree, and nothing here can say how many dead entries it was carrying. The two stay published
as they are, with a candidate named.

**The population a run reaches is not stable and none of the three figures is wrong.** The
three runs of this spec at 500 Blocks materialised 481, 618 and 832 decoration elements, and
row (2)'s own run reported 1,490 after a deliberate pass over the buffer. A decoration gets
an element the first time its row is inside the viewport during a refresh, so how many exist
is a fact about how the output and the frames interleaved on that run. Every figure in this
section is published against the element count it was taken at, for that reason. Row 2's
2026-09-13 block adds the other half of that rule: a walk figure has to be published against
the population's **composition** as well as its size, because the same count of elements
costs very different amounts depending on which of them carry `onRender` work.

**One caveat this reading leaves on every pumped row above.** On the pumped arrangement the
pane held 300 of the 500 Blocks' output, 6,004 lines, when the spec stopped waiting, against
10,001 lines for the same 500 commands on real frames. Whether the rest was still in flight
or was never going to arrive was not established here, and it is recorded because a pumped
reading's population may be well under the one its scenario asked for.

### What none of this covers

- **A window somebody is looking at, for rows 1, 3, 4, 5 and 7.** Those readings were taken
  on a window WebKit was not painting, with the frames pumped by the harness, and the
  reflow row 5 reports is still ordinary JavaScript and DOM work with no compositing pass
  added to it. **Those timings are floors.** Rows 2 and 6 were re-taken on `3e04042` with
  the screen unlocked, and each says at its own row what changed and what did not: row 2
  gained a frame-total figure but could not take a walk-only sample at its own operating
  population, and row 6 has a real frame rate now, kept beside the locked run's floor as
  history. Row 2 was taken a third time on 2026-09-13, at a pane shown to have drained, and
  that is where its walk figure is.
- **Why a walk over 832 elements and a walk over 1,978 differ by a factor of ten.** Reading
  (10) rules out the clock, the element count and the arrangement, and then says plainly
  that the composition of the 832 was never recorded and the two readings do not reconcile.
  Nothing here averages them.
- **What they cost a session rather than a frame.** The 977 ownerless elements and the
  67,466 disposed entries behind them were attributed the same day, and "What the walk was
  walking" above says what they are, why xterm keeps them and what one frame pays for them.
  What nobody has measured is a session: how many a day's work strands, and what a pane's
  resident set looks like after one. The rate is the registration rate, and that is an
  argument rather than a reading.
- **What the two repairs of 2026-09-13 do to any of these populations.** Row 2's attribution
  found every card starting on line 0 and the row-tint bound leaving the registry with no
  fill at all; both were repaired after it, at the code and with tests, and the attribution
  says which commits. Nothing here was re-taken afterwards. The repaired pane draws fewer
  and shorter cards, so the element counts and the walk figures above belong to the
  population the defect produced, and the disposed-entry step is the one number with an
  argument for being unmoved: the two entries a Block strands in the steady state are the
  header and the accent bar, which every card has whatever its rows.
- **Whether the difference between reading (8)'s two arms is the re-anchor**, which it
  explicitly is not: everything else a trim does is in the trimming arm too, and the chase
  is two orders below the 1.5 ms the median frame delta moved. What produced that is not
  something reading (8) was built to separate.
- **A re-anchor that also re-registers row tints.** Reading (8) records that the card being
  re-anchored is always the oldest and so has always lost its tints to `MAX_ROW_TINTS`, so
  the expensive case is not one the product can be driven into.
- **What five hundred end markers cost per trimmed line.** Reading (9) prices them in the
  refresh walk and in the resident set, which is what was asked for, and names the place
  they are not free without measuring it.
- **Where the output that did not arrive on a pumped window went.** Reading (10)'s last
  paragraph records 300 of 500 Blocks drained where a real-frame run drained all of them,
  and says plainly that it did not establish whether the rest was in flight or lost.
- **This machine only**, one build, dev profile, and one pane at 72 by 16. A wider pane
  registers wider tints; it does not register more of them. The re-take was on the same
  machine, not a second one.
- **The scrollback and the cards are not separated** in the memory rows. A control run with
  `wellForm` on the other arm would have separated them and was not taken, and cannot be
  now: the setting and the other arm were deleted on 2026-09-13.
- **Nothing here compares form A with form B.** That comparison is what the owner's choice
  rested on, and the section below this one is where the deleted prototype's own four rows
  are; the two forms were measured on the same machine and on the same commit, and each
  row says which of them it is about.
- **The glyph-edge half of row 3** is not answered, as that row says.
- **The pictures are evidence, not baselines.** Nothing compares them and no run goes red if
  they change.
- **Why the re-take's own populations and pumped-work floors moved, beyond the machine not
  being idle.** Row 2's population count and row 6's pumped-work floor both differ from the
  locked run by more than the lock state alone plausibly explains, and this section says so
  at each row without claiming a cause it did not verify.

## The glass well, form B

> **The prototype these numbers measure was deleted on 2026-09-13.** The owner chose form A
> on those numbers, and the commit *Form B is deleted, and the numbers that chose form A
> stay* removed `ui/src/terminal/WellB.tsx`, the `appearance.wellForm` setting, the Settings
> row that switched between them, and the four e2e scenarios below. **The section stays, and
> every figure in it is still the figure that was read.** It is the record of why form A
> ships: a measurement is the reason a decision was made, and deleting it would leave the
> decision with nothing behind it. Nothing below describes the product as it now is; read
> "The glass well, form A" above for that. No number here can be re-taken either, because
> `tests/e2e/well.e2e.ts` holds form A's rows and form C's and nothing of form B's. Form A's
> row (7) is in the same position since 2026-09-20: the control it measured was deleted and
> its scenario went with it, so six of form A's seven are re-takable.

Form B was phase 2d's second prototype of the Block well: every finished Block drawn in a
read-only xterm instance of its own above the live shell, with the header an ordinary row
rather than a decoration over the shell's own prompt line. `ui/src/terminal/WellB.tsx` was
the whole of it and `docs/ARCHITECTURE.md`'s subsection on the deleted prototype says what
it was. **Nothing was removed from the live terminal's scrollback**, which was the phase's
ruling: the rows were copied, so a pane held each finished Block twice, and three of the
four rows below are about what that cost.

Four measurements were asked for and **all four were taken**, one of them with a named
substitution this section states at the row. The scenarios were the second `describe` in
`tests/e2e/well.e2e.ts`, beside form A's, so the two forms were read on one machine, on one
commit, in one run, and the owner was comparing measurements rather than machines. That
`describe` went with the prototype; form A's seven rows are still there and still re-takable.

### How it was measured

`pnpm e2e:build`, then the `--features e2e` binary launched directly with a throwaway
`HOME` and `TAURI_WEBDRIVER_PORT` and driven over raw W3C WebDriver, exactly as the form A
section above describes. Apple Silicon, macOS 26.6.2, Darwin 25.6.0; dev profile, optimized
with debuginfo, not `--release`. `@xterm/xterm@6.0.0`. Built from `421f65f`. The renderer
was pinned to `webgl`, which is the rung a user gets, and the pin was cleared afterwards.
One pane, 70 columns by 16 rows, at a 1440 by 900 viewport on a 2x display. Medians of five
with the range beside them, milliseconds. **The well was put on form B through Settings,
Appearance, by clicking the control the owner clicks**, and the teardown put it back.

**Row (3) is from a later commit, `3481e91`, and says so at the row.** Finding 9's fix,
which puts a card's first row on the row the shell marked, landed between the two, and row
(3)'s own finding was about the defect it addresses; the other three rows were re-run on
that tree and reproduced, which the task's report records rather than republishing here.

**Three things about the run change what every number below means.**

**The window was hidden, because the machine's screen was locked**, exactly as it was for
form A. `document.visibilityState` answered `hidden`, `IOConsoleUsers` carried
`CGSSessionScreenIsLocked`, and a sampler asking for animation frames was served **none in
a second**. So the harness put a queue in front of `requestAnimationFrame` and flushed it
itself, and **every figure here is a floor rather than the whole cost**: what is missing is
the compositing a visible window would do after the work.

**The instrument is not in the tree.** `TerminalPane.tsx` carried a temporary
`window.__tervinWellB` exposing the pane's handles, the card registry, `searchInPane`,
`clearSearch`, `attachSearch` and the vi-mode functions, and `WellB.tsx` carried four
`performance.now()` reads inside a card's mount effect and one line in the WebGL addon's
own context-loss handler. Both are reverted. Run against the tree as committed, the four
scenarios record their rows as not taken and name the hook, which is the honest failure
rather than a green run that measured nothing.

**`performance.now()` in this WKWebView is clamped to a millisecond**, which is why row (3)
publishes one figure where two were measured: the synchronous search and the highlight pass
that follows it landed in the same millisecond in every one of the fifteen readings.

**Row (1) was re-taken a second time, on `3e04042` on 2026-09-07, with the screen
unlocked, and says so at its own row.** `screenIsLocked()` answered false and
`document.visibilityState` was `visible` throughout. Rows (2), (3) and (4) are not
re-taken here; the paragraphs above still describe the run their own numbers were read
under.

### The four rows

| | method | reading |
|---|---|---|
| **(1)** the per-instance mount cost at 5, 12 and 50 finished Blocks | marks around `term.open`, the WebGL addon and the write, per card | Re-taken on `3e04042`, screen unlocked: `term.open` **15 ms** a card at five Blocks and **25 ms** at fifty; the whole column **175 ms** at five and **2,369 ms** at fifty. All fifty cards kept their WebGL context in all five runs; the live pane fell back to `dom` in two of five. Locked-screen floor, kept as history: `term.open` 14 ms at five and 24 ms at fifty; column 157 ms at five and 6,307 ms at fifty; roughly half the cards lost their context at fifty |
| **(2)** vi-mode scrollback across the boundary | the mode's own cursor, walked 120 rows with real keystrokes | **the live terminal still holds every row**: the oldest Block's output is on lines 0 and 1 of a 983-line buffer with fifty cards above it, and the mode walks into it. The column does not move with the cursor |
| **(3)** search across the live terminal and the cards | `searchInPane` timed, and every addon's own result count | **50 hits in the live terminal and 29 in the cards**, 79 for a pane holding fifty Blocks, and **15 ms** (2-65) to the first of them across 51 terminals. Re-taken on `3481e91`; the other three rows are from `421f65f` |
| **(4)** the reattach replay, and a TUI opening mid-Block | a real daemon, a real `SIGKILL`, and a real `vim` | the replay lands **entirely in the live terminal**: 8,586 rows, about 210 KiB under the daemon's 256 KiB bound, and **the column comes back empty**. A TUI is drawn in the live terminal and its Block gets a header and a sentence rather than a card |

### (1) A card is a whole terminal, and this is what one costs

Five, twelve and fifty finished Blocks of twenty rows each, made by typing real commands
into a real shell (`seq 19 ; : <n>`), with the column emptied and the live buffer cleared
between populations so that "at twelve" is the cost of twelve cards rather than of the
seventeenth through the twenty-ninth. Fifty is `MAX_BLOCK_INSTANCES` itself, so the top row
is the shipped ceiling rather than a number near it.

| cards | `term.open` | the WebGL addon | the write drained | the whole mount | the column, wall clock | resident set |
|---|---|---|---|---|---|---|
| 5 | **14.0** (12-15) | **5.0** (4-6) | **41.0** (11-79) | **60.0** (29-99) | **157** (148-161) | 624,512 KiB |
| 12 | **16.0** (14-88) | **5.0** (4-15) | **115.5** (12-616) | **151.5** (34-719) | **789** (422-1,207) | 688,912 KiB |
| 50 | **24.0** (15-273) | **5.0** (4-29) | **207.5** (35-2,555) | **239.5** (65-2,741) | **6,307** (3,386-7,843) | 634,448 KiB |

The first four columns are per card, over 25, 60 and 250 mounts; the last two are per
population, over five runs each. Idle, before any of this, the four processes a Tervin
window is held 516,256 KiB.

**A card's `term.open` costs five to ten times a pane's.** The section above measured
`term.open` at 2.8 ms a pane at five panes and 2.1 at twelve, on this same build. A card is
14 ms at five and 24 at fifty. The difference this measurement can name is that a pane is
opened *detached*: `TerminalPane`'s `openDetached` opens each terminal into a scratch
element and moves its element into the document afterwards, and the startup section credits
that with 21.0 ms attached against 5.0 detached for the first pane. `WellB` opens straight
into the card's own host. **That is a candidate rather than a conclusion**, because nothing
here tried the other way round.

**The write is the larger half and it is not per card.** `term.write`'s callback fires when
that terminal's rows have drained, and fifty of them mount into one event loop, so each
one's figure carries whatever else the page was draining. That is why the column's cost is
published as wall clock from the first `term.open` to the last row landing rather than as a
sum: adding the per-card figures counts the same milliseconds fifty times.

**Six seconds to draw a column of fifty is the number the ceiling has to answer for.** It
is not six seconds of a user waiting, because the cards are made one command at a time as a
session runs; it is what a pane costs to rebuild, and there is no path in the product that
rebuilds one except this measurement's own.

**Memory does not separate the copy from the scrollback**, and the row does not claim it
does. The resident set at fifty cards is a little under what twelve cost, because the live
buffer was cleared between populations and the fifty-card population holds about a thousand
lines. What the copy costs on its own is the content bytes column of the artefact: a median
of 97 bytes a card, with a spread from 0 to 331.

**The WebGL context is the finding, and it lands on the live terminal first.**

| cards | cards on WebGL, per run | context-loss events, per run | the pane's own renderer |
|---|---|---|---|
| 5 | 5, 5, 5, 5, 5 | 0, 0, 0, 0, 0 | `webgl` in all five |
| 12 | 12, 12, 12, 12, 12 | 0, 0, 0, 0, 0 | `webgl`, then `dom` in the four after it |
| 50 | 29, 50, 26, 27, 27 | 19, 0, 24, 24, 24 | `dom` in all five, and no canvas at all |

Read off the DOM and off the pane's own record: a card is on the WebGL rung exactly while
it has a canvas, because xterm's DOM renderer makes none and `WebglAddon.dispose()`, which
is what a context loss runs, puts that renderer back and takes the canvas away. The pane's
`Handles.renderer` is set to `dom` by the pane's own `onContextLoss` handler, so the last
column is the product's own answer rather than an inference.

**So the risk Task 4 named is real and it is worse than it sounds.** WebKit keeps a bounded
number of WebGL contexts per page and drops the oldest, and the oldest is the *pane's*: by
the second twelve-card population the live terminal had lost its context and fallen to the
DOM renderer, and it never came back. At the ceiling roughly half the cards had lost theirs
too, with 19 to 24 loss events in a single population. **What the user would see is the
terminal they are typing into getting slower because of the cards above it.**
`MAX_BLOCK_INSTANCES` at 50 is not what bounds this; a dozen cards is.

**Re-taken on `3e04042`, 2026-09-07, screen unlocked.** `screenIsLocked()` answered false
and `document.visibilityState` was `visible` throughout. The instrument went back in (the
temporary `window.__tervinWellB` and the four `performance.now()` marks in `WellB.tsx`),
five runs, then both out again; `git status` showed no change under `ui/src/components/`
or `ui/src/terminal/` before this commit.

| cards | `term.open` | the WebGL addon | the write drained | the whole mount | the column, wall clock | resident set |
|---|---|---|---|---|---|---|
| 5 | **15.0** (14-18) | **6.0** (5-7) | **47.0** (24-93) | **66.0** (44-114) | **175** (172-178) | 2,419,744 KiB |
| 12 | **17.0** (15-21) | **5.0** (5-6) | **66.0** (13-137) | **88.0** (38-161) | **480** (477-483) | 2,464,656 KiB |
| 50 | **25.0** (15-39) | **5.0** (5-7) | **115.0** (19-367) | **141.5** (47-409) | **2,369** (2,309-2,400) | 2,558,512 KiB |

Idle, before any of this, the four processes a Tervin window is held 2,442,784 KiB on this
run, well above the locked run's 516,256 KiB; the gap is the same machine-was-not-idle fact
row 2 of form A records, not a change in what a card itself costs to hold, and the resident
set column above is not comparable across the two runs for that reason.

**`term.open` moved little; the column moved a great deal, and in the direction of less
cost.** A card's own open cost is close to the locked floor at every population, 15/17/25
ms here against 14/16/24 ms there. The column wall clock is not: 175/480/2,369 ms here
against 157/789/6,307 ms there, and the widest gap is at the ceiling, where building fifty
cards took about 38% of the wall clock the locked run recorded for the same population,
with a far tighter range too (2,309 to 2,400 ms here, against 3,386 to 7,843 ms there).

**The WebGL-context finding did not reproduce this run.**

| cards | cards on WebGL, per run | context-loss events, per run | the pane's own renderer |
|---|---|---|---|
| 5 | 5, 5, 5, 5, 5 | 0, 0, 0, 0, 0 | `webgl` in all five |
| 12 | 12, 12, 12, 12, 12 | 0, 0, 0, 0, 0 | `webgl` in all five |
| 50 | 50, 50, 50, 50, 50 | 0, 0, 0, 0, 0 | `webgl` in three, `dom` in two |

Every one of the 5, 12 and 50 cards kept its WebGL canvas in every one of the five runs at
every population, with zero context-loss events recorded anywhere in the sweep. The live
pane itself still fell to the DOM renderer in two of the five ceiling runs, so the
underlying fact that WebKit keeps a bounded number of contexts per page is not overturned;
what did not reproduce is the earlier finding that roughly half the *cards* lose theirs by
the ceiling. **This is one more run, not a retraction of the locked-screen one.** Whether
the difference tracks the window actually being visible and composited, general GPU
resource pressure on a machine running other work, or run-to-run variance neither reading
has enough samples to rule out, is not something two runs of five can settle; both readings
are published so the owner is deciding on the full evidence rather than the more alarming
half of it.

### (2) Every row is still in the live terminal, and the column is a second scroll

Fifty cards, fifty instances, a 983-line live buffer, and a needle printed by the oldest
Block of the fifty.

- **The oldest Block's output is on lines 0 and 1 of the live terminal**, with fifty cards
  drawn above it. That is the phase's ruling as an observation: the rows are copied and not
  moved, so what vi-mode, the cross-pane scan and the replay all read is unchanged.
- **Vi-mode walks straight into rows a card is also drawing.** The mode's cursor started on
  line 982 and 120 `k` presses took it to line 862, which is the prompt row of Block 44 of
  49: `tervin % seq 19 ; : <tag>-44`. Every one of those keystrokes was a real keydown.
- **The column does not move with it.** The card column's `scrollTop` was 20,208 before the
  walk and 20,208 after it, in a 20,580-pixel column showing 372 pixels at a time. The live
  terminal's own viewport read 968 both before and after the pumped frame that followed,
  against 967 when the mode was entered. So the mode moves a cursor through the live
  buffer, and the cards above are a separate scroll that stays where it was. **Whether that
  reads as one surface is the owner's call and these are the numbers under it.**

**The mode was turned on through its action rather than through its chord, and that is the
harness rather than the product.** ⇧⌘Space did not arrive: pressed as Command, Shift, Space
and again as Shift, Command, Space, the window received the Space keydown with
`metaKey` and `shiftKey` both **false**, and the Shift keydown itself with `shiftKey`
false. The control in the same scenario is ⌘F, two keys where this is three: it arrived
with `metaKey` true and opened the find overlay. So this WebDriver implementation does not
carry modifier state into a three-key chord, the scenario calls `toggleScrollback` instead,
which is the same function the chord's action calls, and **the motions are still real
keystrokes**, because `scrollbackKey` sees every keydown before the keymap does and `k`
carries no modifier for the driver to lose.

### (3) A search reaches every card, and counts the rows it finds twice

A needle on the command line of every Block, which is therefore on one row of every card
*and* on the same row of the live terminal.

**This row alone was re-taken on `3481e91`**, after finding 9's fix landed, and its table is
that reading. The other three rows are from `421f65f` as the method paragraph says. The
reason for the re-take is in the last paragraph here: the row's own finding was about a
defect that fix addresses, and a number that rested on it could not be left standing.

| cards | terminals searched | hits in the live terminal | hits in the cards | across the pane | to the first hit | the ⌘F overlay |
|---|---|---|---|---|---|---|
| 5 | 6 | 4 | 4 | 8 | **12** (3-14) | `match`, 478 ms |
| 12 | 13 | 12 | 11 | 23 | **9** (4-12) | `match`, 477 ms |
| 50 | 51 | 50 | 29 | 79 | **15** (2-65) | still empty at 1,864 ms |

**The duplication is the finding rather than a flaw in the needle.** A pane holding fifty
Blocks answers a search with seventy-nine hits where a pane holding the same output once
would answer with fifty, and the extra twenty-nine are the same rows found a second time in
the cards. `searchInPane` runs the live terminal's addon and then every instance's own,
which is what marks the card the user is looking at; the count is what that costs.

**Fifteen milliseconds across fifty-one terminals is not what makes a search slow.** The
figures are `findNext` on all of them, which is the cost of a keystroke in the overlay.
Every addon reported its result count in the same millisecond as that call in all fifteen
readings, so the chunked highlight pass this row expected to measure separately is not
separable at this clock's resolution.

**The overlay at fifty cards is the one reading here that got worse and is worth watching.**
Its status region was still empty when it was read at 1,864 ms, where the two smaller
populations answered `match` inside half a second. What that says is that the ⌘F path has
not settled by the time a person would look, not that the search failed: the direct
readings on the same population found the needle in every one of the five runs.

**The cards still do not all hold the command line, and the number moved both ways.** Twenty-one
of the fifty hold no copy of it, which is why the card hits are 29 rather than 50. Before
finding 9's fix the same scenario read 2 of 5, 9 of 12 and 35 of 50; after it, 4 of 5, 11 of
12 and 29 of 50. **So the small populations improved and the largest did not**, and two cards
in this run hold the command line *twice*, which is a range that began a row too early. The
fix is doing what it says on a pane running one command at a time and something else is
happening when many start at once.

**The pairing tested against a burst.** `ui/src/components/terminal-blockcards.dom.test.tsx`
drives a real xterm with ten and twenty commands, with all marks parsed before the events,
in `opens_every_block_on_its_own_prompt_row_when_a_10_command_burst_precedes_the_events`
and `opens_every_block_on_its_own_prompt_row_when_a_20_command_burst_precedes_the_events`.
On the old code, crossing eight discarded the queue and every Block missed its own prompt:
the first Block in the ten-command burst took command 10's row, the first two in the
twenty-command burst took commands 19 and 20's rows, and the rest fell to the cursor.
Both cases now pass because ordinary bursts retain every unpaired start and event credit.
A separate tripwire, `MAX_UNPAIRED_BLOCK_STARTS` at 1,024, sits far beyond the observed
bursts and provides recovery when the backlog suggests a pairing defect: the 1,025th
unmatched start releases both sides and records the loss and the cursor-header fallback
in the Debug feed. That threshold is a recovery policy, not proof that a channel lost data.
**The fifty-card measurement itself was not repeated.**

### (4) The replay lands in the live terminal, and the column comes back empty

A real daemon started with `tervin daemon start`, the window relaunched so it would find
one, six Blocks made into cards, then 20,000 lines printed into the pane, then the window
killed outright with `SIGKILL` and started again. `reattach.e2e.ts` is where this
arrangement comes from and it is worth reading beside this.

- **The pane was reattached.** The restored pane drew *"the session that wrote the output
  above is still running"* and *"Blocks resume from here"*, and neither of the lines a
  replayed-from-snapshot pane draws.
- **The replay is all in the live terminal.** 8,586 rows carrying the flood's marker, in a
  buffer of 8,594 lines and 214,914 characters of text, which is what the daemon's
  `MAX_REPLAY_BYTES` of 256 KiB trims to. The first row back is line 11,415 of the twenty
  thousand, so the bound did its work.
- **The column came back with nothing in it**: no Blocks in the registry, no instances, no
  cards. Form B's column is per-window state built from `block://finished` events, and a
  reattach delivers bytes rather than events. Running one command afterwards drew a card
  again, with the 8,586 replayed rows still in the live terminal above it.
- **A Block twice the pane's scrollback gets no card at all.** The flood's own Block made
  none: its first row had been trimmed out of the 10,016-line buffer by the time it ended,
  so there was no range to copy, and `WellB` draws nothing rather than drawing part of it.

**One identity check in this row did not pass and the row does not lean on it.** The
artefact's two flags, the one saying the session was saved before the kill and the one
saying the pane afterwards is the same session, are both false: the id this scenario
compared, a Block's `pane_id`, is not the id the session snapshot records as `backendId`.
The reattach is established by the pane's own two lines and by the replayed rows, which is
stronger evidence than either flag would have been.

**The layout change before the kill is load-bearing and was found the hard way.** The store
saves the session on a layout change and on nothing else, so a scenario that only runs
commands leaves the next window reading the snapshot the *previous* launch wrote, naming
panes no daemon holds. Two earlier runs did exactly that and read a fresh shell with the
honest old line, which looks identical to a reattach that lost its replay. The scenario now
opens a pane and closes it to provoke a save, and the row records the timestamps either
side.

**And the TUI half.** `vim` opened inside a Block: while it ran, the live terminal's buffer
was the alternate one and the text vim had inserted was in it, and the pane held no card.
After `:q!` the Block's record carries `altScreen: true` and `content: null`, no instance
was made, and the card drew the sentence *"A full-screen program held the grid while this
ran, so these rows were never in the buffer a card copies from. They were drawn in the live
terminal below."* That is the honest absence Task 4 built, observed in a running window.

### Reading the two forms beside each other

The owner's choice is what these two sections exist for, so the four differences the
measurements actually establish, in one place:

- **What a Block costs.** Form A pays a decoration walk that every frame runs over every
  decoration on the terminal, **including the ones it has disposed**: the attribution of
  2026-09-13 found 67,466 disposed entries against 1,000 live ones on a pane of 500 Blocks,
  worth 3.63 ms of that pane's 4.10 ms walk, kept until the pane closes. **That is a step
  rather than a fixed cost and rather than a rising one**, which the sitting later the same
  day measured: about 67,000 of them arrive in a pane's first hundred Blocks, which is a few
  seconds of use, and two more arrive per Block after that, so an hour of work adds a few
  hundred and a day of it adds a few thousand. Four runs reproduced the step and a fifth did
  not, and what separated them is not established. Tervin cannot take them off: the ordering
  that would prevent a strand is what the registry already does, no trim strands anything, and
  `term.reset()` is the only call in xterm's surface that clears one. Form B registers no
  decoration for a Block at all. Unlocked, the walk found no cliff up to 11,977 elements, 6.72
  ms there against 5.70 ms at 6,977. Its reading at the shipped population, 1,490 elements,
  is not taken, 0 of 60 samples in every run; the frame total there was 5.13 ms. The
  locked-screen floor, kept as history: 0.67 ms at 2,988 elements, a cliff to 29.78 ms at
  12,988. Form B pays a whole terminal per Block: mounting one cost 60 ms at five cards and
  240 ms at fifty locked, 66 ms and 142 ms unlocked; building a column of fifty took 6.3
  seconds locked and 2.4 seconds unlocked, the wall clock dropping substantially with the
  screen on.
- **How many Blocks each holds.** Form A holds 500 cards and bounds the *fills* at 2,000
  rows, so the oldest cards keep their headers and lose their tint. Form B holds 50 and
  drops the oldest whole, which costs nothing but the card because the rows are still in
  the live terminal.
- **What the renderer does.** Form A draws every Block in the pane's one terminal and its
  one WebGL context. Form B opens a context per card. On the locked run WebKit took the
  pane's own context away past about a dozen cards, 19 to 24 loss events at fifty, and the
  live terminal fell to the DOM renderer and stayed there. The unlocked re-take lost no
  context at any population, and the live pane still fell to DOM in two of the five ceiling
  runs. The finding weighs for form A only if it reproduces, and two runs of five do not
  settle that.
- **What each one gives up in the interface.** Form A's header shares a row with the
  shell's own text, and the collapse it drew as a curtain over rows that kept their height was
  deleted on 2026-09-20 rather than kept — so form A has no collapse at all. Form B
  gets a header row and a real collapse, and pays with the rows held twice: a search counts
  them twice, and a Block short enough to fit is on screen twice.

### What none of this covers

- **A window somebody is looking at, for rows 2, 3 and 4.** Those readings were taken on a
  window WebKit was not painting, with the frames pumped by the harness, exactly as form
  A's were. **Those timings are floors.** Row (1) was re-taken on `3e04042` with the screen
  unlocked and says at its own row what that changed: `term.open` moved little, the
  column's wall clock dropped substantially, and the WebGL-context-loss finding did not
  reproduce.
- **This machine only**, one build, dev profile, one pane at 70 by 16. The re-take was on
  the same machine, not a second one.
- **Whether opening a card detached would close the gap** between a card's 14 ms and a
  pane's 2.8, or the re-take's 15 ms and the pane's own. Row (1) names `openDetached` as
  the candidate and did not test it either time.
- **What the WebGL context limit actually is.** The rows record when losses began and how
  many cards survived them; nobody read the browser's own ceiling, and the count varied run
  to run at fifty cards on the locked run and did not vary at all, at zero, on the
  unlocked re-take.
- **The chord.** ⇧⌘Space could not be delivered by this harness, so what row (2) proves is
  that the *mode* crosses the boundary rather than that its binding does.
- **A second machine, and a second day.** Row (1)'s two readings are the same machine on
  two different days rather than a second machine; rows (2), (3) and (4) are still one
  sample each.

## The glass well, form C

> **The prototype these numbers measure is not in the product and was never proposed for
> it.** Form A ships and is untouched. Form C was built on 2026-09-19 to answer the one
> question form B's deletion left open — what a finished Block costs as plain DOM — and it
> was measured beside form A in the same runs on the same machine. The recommendation at the
> end of this section is *not* to adopt it, and the reason is not cost.

Form C is a finished Block drawn as ordinary DOM: a `div` per row and a `span` per run of
cells that agree on every attribute, read out of xterm's public buffer API, with the header
the product's own `BlockHeader`. Its second half is the ruling form B did not make: **the
finished rows leave the live grid**, so only the running Block is in it. `term.clear()` is
the only call in xterm's public surface that removes scrollback, and it is what the
prototype uses.

Three files were the whole of it: `ui/src/terminal/wellc.ts` reads the buffer,
`ui/src/terminal/WellColumn.tsx` drew the column, and `ui/src/terminal/wellc-probe.ts` was the
instrument. The last two were deleted with spec 049 (`16c465d2`); `wellc.ts` stayed, as the
reader the command cards take their rows through. The numbers below are kept as measured. The six scenarios are the
second `describe` in `tests/e2e/well.e2e.ts`, beside form A's, so the two forms were read on
one machine, on one commit, in one run.

### How it was measured

`pnpm e2e:build`, then the `--features e2e` binary launched directly with a throwaway `HOME`
and `TAURI_WEBDRIVER_PORT` and driven over raw W3C WebDriver, exactly as the two sections
above describe. Apple Silicon, macOS 27.0, Darwin 27.0.0; dev profile, optimized with
debuginfo, not `--release`. `@xterm/xterm@6.0.0`. The renderer was pinned to `webgl`, which
is the rung a user gets, and the pin was cleared afterwards. One pane at a 1440 by 900
viewport on a 2x display; the column takes the upper half of the well and the grid reflowed
to 71 columns by 11 rows once, before any population. Medians of five with the range beside
them, milliseconds.

**Four things about this run change what every number below means.**

**The window was visible and the screen was not locked**, which is the opposite of the
condition form A's and form B's original readings were taken under. `document.visibilityState`
answered `visible`, `screenIsLocked()` answered false, and the sampler was served **61
animation frames in an idle second**. The harness still put its queue in front of
`requestAnimationFrame` and flushed it itself, because that is the instrument form B's
comparison used and a figure taken the other way would not be comparable; so a "frame" below
is still one flush of that queue, and what is missing from it is still the compositing a
visible window does afterwards.

**The instrument is not in the tree.** `ui/src/main.tsx` carried one line,
`import "./terminal/wellc-probe"`, for the measured run, and it was reverted before this
commit. `TerminalPane.tsx` was not touched at all: the probe wraps `Terminal.prototype.open`
to find the terminals, which is why this measurement could be taken while another agent was
writing in that file. Run against the tree as committed, the six scenarios find no hook and
record every row as not taken, naming it.

**The build is from a dirty tree.** `headCommit()` records `1d1e6cf`, and the working tree
also carried uncommitted work by two other agents — `blockcards.ts` (+295 lines),
`TerminalPane.tsx` (+15) and `base.css` (+202) among them — which moved slightly between
runs. Form A's figures here are therefore form A *as it stood that afternoon*, not form A as
`1d1e6cf` shipped it, and the form A rows above remain the authority on form A.

**`performance.now()` in this WKWebView is clamped to a millisecond**, measured by form A's
row 2. Every per-frame mean below is a mean of samples that are each 0 or 1, so it is a
count of clock boundaries crossed rather than a duration, and it is published as what it is.

### The six rows

| | method | reading |
|---|---|---|
| **(1)** the column's build cost at 5, 12 and 50 finished Blocks | the buffer read and React's commit, timed around a `flushSync` | **1 ms** (1-2) at five, **2 ms** (2-3) at twelve, **6 ms** (5-6) at fifty, against form B's 175, 480 and 2,369 ms for the same populations unlocked. **The pane ended on `webgl` in all fifteen runs**, before the column and after it, with three canvases throughout |
| **(2)** the resident set at each | every process of the window, summed, before the column, after it and after the grid was cleared | **345,872 KiB** (334,320-352,000) at five, **382,016** at twelve, **457,712** at fifty, and building the column moved it by less than the noise between runs: the largest step was **1,568 KiB** at fifty and the sign was not consistent |
| **(3)** selection across the boundary | a real pointer, with a control drag inside one card, and the Selection API asked directly | **the boundary cannot be crossed, and the reason is structural**: on the WebGL rung the live grid has **no text node at all** — no `.xterm-rows`, no accessibility layer, three canvases — so a range has nothing in the grid to end on. Inside a card the range works and carries the row's text. **The drag itself is not taken**: the control failed the same way it did, so this measures the instrument |
| **(4)** search across the boundary | one needle, counted in the grid and in the cards | **two indexes and the product searches one**. With the rows in both places: **228** hits where the pane holds 114, form B's double count exactly. With only the live Block in the grid: **114 in the cards and 1 in the grid**, and the product's own ⌘F answered for the grid alone — the 114 were found by this harness, because nothing in Tervin can search a card |
| **(5)** vi-mode scrollback across the boundary | the mode's own function, then forty real `k` presses | **the mode has nowhere to go**. Twelve Blocks, 5,832 pixels of column, and after the clear the buffer is **11 lines**: the strip reads *"Scrollback vi-mode · line 1 of 11"* and the column's `scrollTop` never moves off 0 |
| **(6)** the reattach replay | a real daemon, a real `SIGKILL`, a real relaunch | **the column comes back empty and the next Block destroys the replay**. 10,022 rows came back into the grid and the grid's own two sentences confirm a reattach; no card was rebuilt. The first Block to finish afterwards takes the grid from **10,011 rows to 11** |

### (1) A card is a subtree, and this is what fifty of them cost

Five, twelve and fifty finished Blocks of twenty rows each, made by typing real commands
into a real shell (`seq 19 ; : <tag>-<n>`), with form A's registry emptied between
populations so that "at twelve" is the cost of twelve cards. The populations are form B's,
so the three forms are read at the same counts.

| cards | read out of the buffer | React's commit | the column, wall clock | a scroll of the column | elements | spans | rows | cells |
|---|---|---|---|---|---|---|---|---|
| 5 | **0** (0-1) | **1** (1-1) | **1** (1-2) | **0** (0-0) | 151 | 95 | 95 | 145 |
| 12 | **1** (0-1) | **2** (1-2) | **2** (2-3) | **0** (0-0) | 361 | 228 | 228 | 348 |
| 50 | **1** (1-1) | **5** (4-5) | **6** (5-6) | **0** (0-0) | 1,501 | 950 | 950 | 1,450 |

**Six milliseconds against form B's two and a half seconds.** Form B's unlocked re-take
built a column of fifty in **2,369 ms** (2,309-2,400) and its locked floor was 6,307 ms;
form C builds the same fifty in **6 ms**. That is what the difference between fifty terminals
and one subtree is worth, and it is the largest number in this document.

**The read is not the cost; React is.** At fifty cards the buffer read is 1 ms and the commit
is 5. Nine hundred and fifty rows become nine hundred and fifty spans, one per row, because
`seq` output carries no attributes: a run is a maximal span of cells that agree, so an
unstyled row is one element and a coloured `ls` would be several. **The element count is
therefore a floor for a real pane**, and the row says so rather than claiming it is the
number for all output.

**Scrolling the column costs nothing this clock can see.** Twenty scroll positions, each
followed by a forced layout read, answered 0 ms at every population. What a pumped frame
cannot see is what a DOM column really costs, which is paint and composite, and that is named
in "What none of this covers".

**The WebGL context is not at risk, which is the finding form B's ceiling makes worth
stating.** The pane was on `webgl` before the column and on `webgl` after it in **all fifteen
runs**, with three canvases throughout — xterm's own — and no context-loss event anywhere.
Form C opens no GL context, because a card is not a terminal.

| cards | the pane before the column | the pane after it | canvases |
|---|---|---|---|
| 5 | `webgl`, 5 of 5 | `webgl`, 5 of 5 | 3 |
| 12 | `webgl`, 5 of 5 | `webgl`, 5 of 5 | 3 |
| 50 | `webgl`, 5 of 5 | `webgl`, 5 of 5 | 3 |

**The rung is read off the DOM rather than off the pane's own record**, with form B's
argument behind it: a terminal is on the WebGL rung exactly while it has a canvas. Form B
could read `Handles.renderer`; this instrument deliberately does not go into `TerminalPane`,
so what it has is the element rather than the product's word for it.

**And form A, read in the same loop, on the same populations.** The work in one pumped frame,
with the viewport scrolled between flushes so the decoration walk actually runs:

| cards | form A, per pumped frame | form C, per pumped frame | form A's decoration elements |
|---|---|---|---|
| 5 | **0.25 ms** (0.22-0.43) | **0.10 ms** (0.07-0.10) | 10 |
| 12 | **0.23 ms** (0.23-0.23) | **0.10 ms** (0.08-0.12) | 10 |
| 50 | **0.25 ms** (0.23-0.27) | **0.10 ms** (0.08-0.10) | 20 |

**These are small numbers and the difference between them is not the finding.** Sixty of
sixty flushes did work in every run, and both columns are means of 0s and 1s on a clock that
ticks once a millisecond. What the pair does establish is that at these populations neither
form is doing anything expensive per frame, and that form A's cost is not here: it is at 500
Blocks and in the disposed-decoration list the section above attributes, which form C does
not have because it registers no decorations.

### (2) Moving the rows does not move the memory

| cards | form A | after the column was built | after the grid was cleared |
|---|---|---|---|
| 5 | **345,872 KiB** (334,320-352,000) | **340,048** (306,688-352,112) | **341,616** (308,192-352,096) |
| 12 | **382,016** (372,064-386,080) | **382,256** (372,720-386,208) | **382,336** (372,592-386,256) |
| 50 | **457,712** (410,336-461,008) | **457,664** (413,856-461,024) | **457,664** (414,144-461,072) |

**The column costs less than the run-to-run noise.** The three readings at each population
are taken seconds apart on one window, and the largest step between them is 1,568 KiB at
fifty cards, with the sign inconsistent — at five the middle reading is *lower* than the
first. What this row can say is that fifteen hundred elements and nine hundred and fifty rows
of text are not a measurable weight beside a Tervin window, and that taking the same rows out
of xterm's buffer does not give any of it back either. **What it cannot say is what either
side costs on its own**: the resident set is the whole window and nothing here separates the
buffer from the DOM.

### (3) There is nothing in the grid for a selection to reach

The most important row, and it answers in two parts.

**A real pointer could not be driven, and the control says so.** A drag inside one card —
which is the control, and which a working instrument must pass before the boundary drag means
anything — selected nothing: `document.getSelection()` came back empty with its anchor and
focus both in `div.xterm-helpers`. The boundary drag did the same. This is the failure form
A's row (4) recorded for the same reason, now with a real W3C Actions pointer rather than
synthetic mouse events, and it is still the instrument rather than the card. **So the drag
sub-claim is not taken.**

**The Selection API needs no pointer, and its answer is structural.** Asked to span from a
text node inside a card to whatever the grid offers:

- inside a card the range works: `"l-mu8oeylj /' ; : 3"`, nineteen characters, and
  `document.execCommand("copy")` accepted it;
- **the grid offers nothing to end on.** `.xterm-rows` is absent, the accessibility layer is
  absent, and the pane's screen holds three canvases. On the WebGL rung the terminal's text
  is pixels, so there is no node a range can name.

So a native selection cannot cross this boundary in either direction, and a copy of one would
carry the cards' half only. **Form A has no boundary at all**: its rows are the terminal's own
and its header is `pointer-events: none` over them, which is what row (7) above measures.

**One thing the prototype had to add, and it is worth writing down.** The page's stylesheet sets
`user-select: none` on the body — *"selection is enabled per surface, so a stray drag never
selects chrome"* — so a card is a surface that has to opt in. The first reading of this row
was taken without that line and reported a selection of nothing; the cause was the
stylesheet rather than the boundary. **Not re-taken on the `dom` rung**, where xterm does
draw rows as elements and the answer might be different.

### (4) One pane, two indexes, and the product searches one

A needle on every output row of six Blocks, so it is in the cards and in the grid.

| | hits in the grid | hits in the cards | across the pane |
|---|---|---|---|
| with the rows still in both | 114 | 114 | **228** |
| with only the live Block in the grid | 1 | 114 | **115** |

**The clear is what stops the double count, and it is the only thing that does.** The first
row is form B's finding reproduced exactly: a pane holding 114 needles answers with 228 while
the rows are held twice. Form C's ruling removes the duplicate — but only because the rows
are gone from the grid, which is what rows (5) and (6) are about.

**The product's own search sees the grid alone.** ⌘F answered `match` for the one hit left in
the live grid. The 114 in the cards were counted by this harness with `String.indexOf` over
the model the cards were built from, because **nothing in Tervin can search a card**: form C
would need a second search implementation, a merged count and a way to scroll a card into
view, and none of that exists. Both counts landed inside a millisecond at this population, so
this row prices none of it.

### (5) The mode walks an eleven-line buffer

Twelve Blocks, then the grid cleared, then the mode entered through the function its chord's
action calls — ⇧⌘Space is not deliverable by this harness, which form B's row (2) records.

- **Before the clear**, the buffer is 253 lines with 242 above the viewport, and vi-mode walks
  into the oldest Block's rows exactly as it does today.
- **After it**, the buffer is **11 lines** with **0** above the viewport. Forty real `k`
  presses leave the strip reading *"Scrollback vi-mode · line 1 of 11"*.
- **The column does not move with the cursor**: `scrollTop` was 0 before and 0 after, in a
  5,832-pixel column showing 273 pixels at a time.

**So the mode does not cross the boundary; it stops at it.** This is not a defect in the
prototype that a better one would fix: vi-mode scrollback is a mode over xterm's buffer, and
form C's ruling is that the buffer no longer holds the history. Any form C that keeps the
mode has to reimplement it over the DOM.

### (6) The column comes back empty, and the next Block takes the replay with it

A real daemon started with `tervin daemon start`, the window relaunched so it would find one,
six Blocks made into cards and the grid cleared, then 20,000 lines printed into the pane, then
a layout change to provoke the session save that form B's row (4) found the hard way, then
`SIGKILL`, then a relaunch.

- **The pane was reattached.** The grid itself carries *"is still running"* and *"Blocks
  resume"*; the pane's DOM says only `pane 1`, because those sentences are drawn into the grid
  and a WebGL pane draws them on a canvas. Reading them out of the buffer is what establishes
  this row.
- **10,022 non-empty rows came back**, in a buffer of 10,023.
- **The column came back with nothing in it**: no cards, and form A had none either. A column
  built from `block://finished` events is per-window state, and a reattach delivers bytes.
- **And then the row that matters.** The replayed rows are in the grid and no card holds them.
  One command was run, it finished, and form C's clear took the grid from **10,011 rows to
  11**. Ten thousand rows of a user's own history, which they could have scrolled to a moment
  earlier, are gone and nothing holds a copy.

**That is not a bug in the prototype either.** Form C's rule is "the finished rows leave the
grid", the reattach path has rows with no Block behind them, and the rule cannot tell the
difference. A form C that shipped would need the clear to know which rows a card holds, which
`term.clear()` cannot express: it clears everything above the cursor or nothing.

### Reading the three forms beside each other

- **What a Block costs to build.** Form A registers decorations as the Block ends and has no
  column to build. Form B pays a whole terminal per card: 2,369 ms for fifty, unlocked. Form C
  pays a React commit: **6 ms for fifty**, of which 1 ms is reading xterm's buffer.
- **What the renderer does.** Form A draws every Block in the pane's one WebGL context. Form B
  opens a context per card and took the pane's own context away past about a dozen cards on the
  locked run. Form C opens none, and the pane stayed on `webgl` in all fifteen runs.
- **What each holds.** Form A holds 500 cards and bounds the fills at 2,000 rows. Form B held
  50 and kept every row twice. Form C holds the rows once, in the DOM, and the grid holds the
  live Block alone — which is why its search does not double-count and why nothing else works.
- **What each gives up.** Form A gives up a header row of its own and a real collapse. Form B
  gave up the rows being held once. **Form C gives up selection across the boundary, search
  across the boundary, vi-mode over history, and the reattach replay** — all four of the things
  the grid gives form A for nothing.

**The recommendation is not to adopt form C**, and the reason is the last line rather than any
figure in the tables. On cost it wins everything: four hundred times cheaper than form B to
build, no GL context, no measurable memory, and a per-frame cost at or below form A's. On
behaviour it loses every question that was asked of it, and one of those losses is silent
destruction of a user's replayed scrollback. If the design's 12px gap and 10px corner are
worth reopening this, the variant to measure next is DOM cards that *do not* take the rows out
of the grid: that keeps vi-mode, the ⌘F overlay and the replay working, and it pays form B's
double-hold without form B's renderer cost. **Nothing here measures that variant.**

### What none of this covers

- **Paint and composite, which is what a DOM column actually costs.** Every timing here is a
  pumped frame, and a static subtree does no JavaScript per frame at all: form C's 0.10 ms is
  the page's other work, not the cards'. A 1,501-element column's real cost is layout and
  paint on a window WebKit is compositing, and **nobody measured it**.
- **A real drag.** Rows (3) and form A's (4) both fail the same way and for the same reason:
  no instrument in this harness can make a selection with a pointer. The structural answer
  stands without it; the interaction does not.
- **The `dom` rung.** Every reading is on `webgl`. Whether a selection could cross the
  boundary with xterm's DOM renderer, which does draw rows as elements, is not measured.
- **Output with attributes.** The populations are `seq` output: one span per row. A pane of
  `ls --color`, a diff or a test runner's output would have several, and the element count and
  commit cost would rise with them. **This measurement does not say by how much.**
- **A pane at form A's ceiling.** Fifty was form B's bound and is the largest population here.
  Form A holds 500 cards, and what a 500-card DOM column costs was not taken.
- **This machine, one build, one afternoon**, on a dirty tree that two other agents were
  writing in. Rows (1) to (5) are one run of five, at 17:43 UTC; row (6) is one run, at 17:33,
  ten minutes earlier on the same commit and the same machine.
- **Whether `term.clear()` is even the right instrument.** It is the only public call that
  removes scrollback, and it removes all of it. A form C that shipped would need something
  narrower, and nothing here establishes that such a thing exists.

## Usage's board reads (`insights_series`)

Spec 011's one command reads two things from the board with no cap: every verdict on the open
project's Tasks and every Task that records no project (`Store::verdict_counts`), and every gate
row on the machine (`Store::gate_waits`, which has no index on `requested_at` or `spec_id` and
takes no schema change to get one). Both hold the board's connection lock while they run, so
another board command waits behind them; the command runs on the blocking pool, so the window
does not. `review-gate.md` said this would be measured or said not to be. It was measured, on
16 November 2026.

### How it was measured

`times_the_insights_reads_at_one_and_ten_thousand_rows` in `crates/tervin-work/src/store.rs`,
ignored by default and run by hand:

```sh
cargo test -p tervin-work --release --lib -- --ignored --nocapture times_the_insights_reads
```

A real board file in a temporary directory, built by the store's own `open` and migration. One
Task filed through `create_task`, then, in one SQL transaction on the same connection, N Tasks
copied from it, one verdict and one gate per Task (a third of the gates open, the rest
answered between 0 and 59 minutes later), all in the open project and inside the window. Each
read is taken seven times on the same file and each run asserts that it counted all N rows.
Release profile, Rust 1.97.1, `rusqlite` 0.40.1 with bundled SQLite, at `da67dd0`. Apple M1
Max, macOS 27.2.1, two runs a minute apart.

### The readings

Minimum, median and maximum of seven, per read. The two runs agreed on the minimum and the
median; the maxima are the second run's, and the first run's are in brackets.

| Rows of each | `verdict_counts` | `gate_waits` |
|---|---|---|
| 1,000 | 0.52, 0.53, 0.60 ms (1.06) | 0.43, 0.44, 0.46 ms (0.80) |
| 10,000 | 6.3, 6.4, 117.6 ms (8.8) | 5.3, 5.6, 55.5 ms (63.0) |

Linear in the rows, about 0.6 µs per verdict and 0.55 µs per gate, which is the parse of each
selected time in Rust rather than the SQL. **The maxima are the machine, not the read**: the
load average was 96 while these ran, because other agents were building in other checkouts, and
a single run of seven landing on a busy core is what a 117 ms maximum beside a 6.4 ms median
looks like. A board a person has filled by hand holds far fewer than 10,000 of either.

### What none of this covers

- **Other projects' rows.** Every row here is the open project's. The gate read scans every gate
  on the machine and drops other projects' in SQL; how much that costs when most of the file is
  somebody else's board was not measured.
- **The window's side.** The time from the click to the figures on screen, the IPC round trip
  and the render, was not taken. No frame budget is claimed.
- **Contention.** What a board write waiting behind a 10,000-row read feels like was not
  measured; the lock is held for the read's duration above, no longer.
- **An idle machine.** Both runs were on a loaded one, so the medians are an upper estimate of
  what this read costs alone, and nothing here says by how much.

## Frames, as Diagnostics counts them (spec 016)

Diagnostics' Renderer card says how many frames the terminal drew in the last second and how
many were late. Every pane's `term.onRender` asks for one animation frame, and that frame's
timestamp goes to `ui/src/lib/framesample.ts`, which keeps its counts outside React; the card
reads and clears them once a second. A frame is late when its gap is over twice the mean gap
of the first second of drawing; a gap over a second is the output pausing and starts a new
run. With nothing drawn the card says "Idle, nothing to measure." No number is recorded here
yet: jsdom cannot paint, so the count is read in the real window (016 T078), not by a test.

## A checkpoint of this repository (spec 017)

What the person waits for before a prompt, and what runs in the background after a command
(`checkpoints::after_block`). Taken on 22 December 2026 with
`TERVIN_MEASURE_CHECKPOINT=1 cargo test -p git-service --lib measure_ -- --nocapture`: 2,793 tracked files,
Git from the PATH, a temporary store, one reading each, and **a load average of 57 from other
builds on the machine**, so these are upper estimates.

| | reading |
|---|---|
| the first checkpoint, every file copied | 7.3 s |
| one with nothing changed | 0.24 s and 0.26 s |

Not measured: an idle machine, a checkpoint inside the running app, and a repository of another size.

## Project search at 50,000 passages (spec 014)

Spec 014's search reads a project's text into `knowledge.sqlite3` and answers by words (FTS5,
`bm25`), and, with an embedder chosen, by the cosine of 384-float vectors scanned in Rust and
fused with the words' ranks. The bench states the budget: the palette asks after each 150 ms pause
in typing, so a query over **50 ms** is one a person waits on, before the embedder's own round
trip. Measured on 17 December 2026.

### How it was measured

`crates/file-index/benches/knowledge.rs`:

```sh
cargo bench -p file-index --bench knowledge
```

A tree of 5,000 files in 50 folders, each 400 lines of five words drawn from sixteen, written to a
temporary directory: 50,000 forty-line passages. The first index of the whole tree is timed once,
since that is what a first reindex does. Each passage is then given a 384-float vector from a
seeded generator, the size `bge-small-en` and `all-MiniLM-L6-v2` make, and the query is
another. Criterion, 20 samples each. Release profile, Rust 1.100.1, bundled SQLite, Apple M5 Max,
64 GB, macOS 27.2.1, with a load average of 11 from other builds on the machine.

### The readings

| | reading |
|---|---|
| a first index, from disk | 50,000 passages from 5,000 files in 1.3 s: 38,000 passages a second |
| `fts`, "walrus parser", 20 passages | 51 ms (49–53) |
| the cosine scan, 20 nearest | 33 ms (32–33), was 94 ms (92–97) |
| `fused`: both, then reciprocal rank fusion | 98 ms (88–111), was 238 ms (213–265) |

**The cosine scan is under the budget; the fused answer is not.** The scan first read every
passage's text and decoded every vector into a fresh `Vec`, and took 94 ms. Since T042
(`specs/014-knowledge-memory/tasks.md`) it scores each vector straight from its blob and reads text
only for the passages it keeps, re-measured on 18 December 2026 at the same load average: 33 ms,
with no native extension. The fused answer is the words' query plus the scan, and the words' query
alone sits at the budget, because two words drawn from sixteen match nearly every passage, which
is the worst case `bm25` has. A project of a few thousand passages is under the budget by the same
arithmetic, linear in rows.

### What none of this covers

- **The embedder.** Its round trip for the query is added to every fused search and was not
  measured; a local model answers in tens of milliseconds, a remote one in whatever its network
  takes.
- **An idle machine.** The load average was 11, so the readings are an upper estimate.
- **The window.** The time from a keystroke to rows on screen was not taken.

## The orchestration graph, at 200 and 500 nodes

Spec 010's question was whether the SVG graph holds up past `SVG_NODE_CEILING`. Measured on
24 December 2026 in the real window, three runs, by `tests/e2e/fleet-scale.e2e.ts`:

```sh
TERVIN_E2E_FLEET=1 pnpm e2e:spec -- tests/e2e/fleet-scale.e2e.ts
```

The nodes are fifty finished Threads and their tool calls in the Trace view. The gap between
animation frames was recorded over a five second drag, one pointer move a frame, and over playback
at 4x. Apple M5 Max, macOS 27.3.1, the `dev` profile, a load average of 4.0 to 5.5 with the run itself in it.

| | median | 95th percentile | worst |
|---|---|---|---|
| 200 nodes, drag | 17 ms | 18 ms | 18, 89 and 63 ms |
| 200 nodes, playback | 17 ms | 18 ms | 20, 20 and 25 ms |
| 500 nodes, drag | 20, 19 and 17 ms | 36, 33 and 18 ms | 47, 45 and 21 ms |
| 500 nodes, playback | 17 ms | 18 ms | 25, 32 and 23 ms |

17 ms is one frame at 60 Hz. **200 nodes keep up; at 500 a drag lost frames in two runs of three
and playback did not.** Nothing switches renderer on this, and a canvas path is not justified by it.

Not measured: a release build, a trackpad's own events, more than 500 nodes, and a graph of
running Threads, whose glow and changing words these finished ones do not draw.

## Finished Blocks as DOM

Form C above is the prototype. This is the column that shipped (spec 049): 50, 500 and 2,000
finished commands in one pane, the last being `MAX_PANE_CARDS`, past which the oldest cards leave.
Measured on 24 December 2026 in the real window by `tests/e2e/cards-scale.e2e.ts`:

```sh
TERVIN_E2E_CARDS=1 pnpm e2e:spec -- tests/e2e/cards-scale.e2e.ts
```

A real shell ran every command, each printing sixty lines of styled `ls -lG` or `git log -p`, so
each card is folded to ten. Apple M5 Max, macOS 27.3.1, the `dev` profile, a load average of 5 to 10
with the run itself in it. Two runs, both shown. A third is left out: the screen locked during it.

| | 50 cards | 500 cards | 2,000 cards |
|---|---|---|---|
| laying out the whole column from nothing | 10 and 10 ms | 93 and 89 ms | 364 and 355 ms |
| scrolling it at 300 px a frame, median | 17 and 17 ms | 17 and 17 ms | 17 and 17 ms |
| the same, 95th percentile | 18 and 18 ms | 19 and 18 ms | **74 and 74 ms** |
| the same, worst | 18 and 18 ms | 58 and 34 ms | 140 and 136 ms |
| frames while typing at the prompt, 95th percentile | 18 and 18 ms | 18 and 18 ms | 31 and 30 ms |
| the same, worst | 21 and 22 ms | 20 and 32 ms | 247 and 35 ms |
| the page's process, physical footprint | 286 and 287 MiB | 453 and 417 MiB | 533 and 547 MiB |
| the page's process, resident | 343 and 427 MiB | 683 and 782 MiB | 2,184 and 2,253 MiB |

**A pane of 500 commands is smooth. One of 2,000 is usable and drops frames while it scrolls.**

### What a finished command cost the others

The first run found a fault. Each command took 17 ms to arrive as a card up to 50, and 130 ms on
the way from 500 to 2,000: the column made a new link matcher at every draw, so every visible line of
every card was matched and drawn again when any command ended. Keeping the matcher and the lines
that did not change brought it down. Shell, store and window together, for one command:

| on the way to | before, one run | after, two runs |
|---|---|---|
| 50 cards | 17 ms | 17 and 19 ms |
| 500 cards | 27 ms | 20 and 18 ms |
| 2,000 cards | 130 ms | 68 and 68 ms |

It still grows with the cards in the pane. What is left was not taken apart.

### `content-visibility: auto`

The spike found it harmful on folded cards in Chromium. In WebKit, at 2,000 cards, it took the
scroll's 95th percentile from 74 to 18 ms in both runs, with a worst frame of 78 and 310 ms against
140 and 136. It is not applied: two runs of one kind of output are not enough to change what every
pane does, and the worst frame got worse in one of them.

### What this does not cover

- **Paint and composite time.** WKWebView gives a page neither.
- **The time from a key to its glyph.** The frames while typing say whether the cards delay a
  frame, and nothing about the echo.
- **Opened cards, a release build, and output of another shape.**

## Memory held by panes nobody is looking at (#927)

What an unseen pane costs, before and after Tervin began to let go of what nobody can see. Two things
go: the WebGL drawing of a pane out of sight for a minute (`ui/src/terminal/drawing.ts`), and the
rows a finished command leaves behind in xterm once its card holds them (`clearGrid` in
`ui/src/terminal/history.ts`). `specs/idle-panes-927/decision.md` says why those two and not the
scrollback.

### How it was measured

`tests/e2e/idle-panes.e2e.ts`, on 2026-12-26, in Tervin's own window over a scratch profile. Apple
M5 Max, 64 GB, macOS 27.3.1, the `dev` profile (optimized, with debuginfo). "Before" is the same tree
with the interface of its base commit. One pane to a tab, 151 columns by 32 rows, each canvas 2,265 by
1,504 pixels.

- **The figure is the physical footprint** of a process, from `footprint -f bytes`: its dirty,
  compressed and swapped memory. The shells and what runs in them are not counted, and there was no daemon.
- **One launch for each reading, three launches for each row**, the two builds in turn. Every value is
  the median, with the lowest and highest beside it.
- **`full`** is 11,000 lines printed by a command that is still running, so the grid holds the default
  limit of 10,000 rows and the screen. **`finished`** is the same output with its command ended.
- **Read twice**: once steady, from 70 seconds after the last pane was filled, and again after a full garbage collection
  the script brings about by allocating and confirms. The second is the one below; the first is given
  where it differs.
- **The Mac was busy**, at a load of 8 to 128, and the screen was locked for 33 of the 48 readings. No
  reading was dropped for either.

### The readings

The page's process, in MiB, with the last pane in front and the others out of sight:

| panes, contents | before | after | less |
|---|---|---|---|
| 10, full | 858 (842–878) | 511 (465–558) | 347 |
| 10, finished | 893 (832–1,029) | 218 (216–218) | 675 |
| 20, full | 1,411 (1,384–1,469) | 836 (831–853) | 575 |
| 20, finished | 1,516 (1,488–1,533) | 392 (365–434) | 1,124 |

**Without a collection the saving comes later.** Before one, twenty full panes stood at 984 MiB
(836–1,010) and ten at 598 (465–702), with the drawing already gone: WebKit gives memory back in its
own time.

The other processes do not grow with the panes in any way that matters. The host held 42 to 61 MiB,
the network process about 5, and the GPU process 239 to 254 in every launch but one, where it held 25.

**What is left for a full pane is its rows**, about 27 MiB each for the default scrollback. They are kept
on purpose.

**Every pane had WebGL when it was shown again.** WebKit gives a page sixteen contexts. Before, twenty
panes left four on the slower DOM renderer until they were closed, in every launch. After, one context
was held while nineteen panes rested, and all nineteen were given one when they were shown.

### Coming back

From the click on a tab to the pane drawn, over 168 returns for each build: 27 ms at the median and 81 at
the 95th percentile, against 9 and 22 for a pane that never let go. The worst were 1.6 and 2.1 seconds, in
a launch at a load of 128, and 1.5 seconds at a load of 54; no return below that load took over 131 ms.

The same file checks what comes back, by reading the canvas's pixels in the pane's first frame. A
running command scrolled up, `less` and an inline image were the same to the pixel as before they
rested, output that arrived meanwhile was there, and after a change of theme and window size the first
frame had the new colours and size. The screen was locked for those runs.

### What this does not cover

- **Empty panes**, which were read only with the prototype of the same release: twenty went from 817 MiB to
  187. An empty pane has no rows to let go of.
- **A release build, other pane sizes, splits, a 1x display, and panes held by the daemon**, which keeps
  a screen of its own for each.
- **A return seen by a person.** The first frame was read from the canvas and not watched.

## A picture behind the terminal

A picture (#995) needs xterm's `allowTransparency`, which is set only while one is drawn. Taken on 27 December
2026 in a `WKWebView` in a process of its own, with xterm 6.0.0 and its WebGL addon at 180 by 50 cells: 24 MB of
short coloured lines written at once, seven times for each, in turns. The picture was 2560 by 1600 at 14%.

| | Output, median | Lowest to highest | One full draw, median |
| --- | --- | --- | --- |
| WebGL, plain | 80.3 MB/s | 72.5 to 89.9 | 1.05 ms |
| WebGL, picture | 77.4 MB/s | 71.6 to 89.6 | 1.00 ms |
| DOM, plain | 79.5 MB/s | 73.8 to 87.0 | 2.00 ms |
| DOM, picture | 72.3 MB/s | 53.2 to 80.8 | 1.95 ms |

The medians are 4% and 9% lower with a picture. The runs overlap, and the machine was at a load of 82, so this
does not say how much of that is the picture. Both renderers drew it behind plain and
coloured text; `docs/DESIGN.md`, "The one picture", has where WebGL does not.

**What this does not cover**: Tervin's own window and the Blocks in it, a quiet machine, battery use, and
Chromium.

## Against Ghostty and Terminal.app (#335)

Taken on 1 January 2027 on a MacBook Pro with an M5 Max and 64 GB, macOS 27.3.1, on mains, load average 5 to 8.
Ghostty 1.4.0, Apple's Terminal as it comes with that macOS, and Tervin at the commit that adds this section. Each
at 151 by 32 with an empty shell, 8 MiB a round, the median of three rounds.

**Milliseconds to process a MiB of output, lower is better.** `scripts/terminal-drain.py` sends the text and asks
where the cursor is, which is answered only once all of it is processed. The texts are vtebench's (`ead8003`), but
for the first. vtebench's own clock was not used: it times the writes, and Tervin takes up to 16 MiB before it has a
program wait, so its medians put Tervin level with Ghostty when it is not.

| Text | Tervin | Ghostty | Terminal.app |
|---|---|---|---|
| Build log lines, 105 characters | 16 | 3 | 25 |
| dense_cells | 14 | 4 | 23 |
| medium_cells | 51 | 4 | 40 |
| sync_medium_cells | 51 | 4 | 40 |
| unicode | 97 | 3 | 93 |
| scrolling | 103 | 12 | 92 |
| scrolling_fullscreen | 130 | 8 | 72 |
| scrolling_bottom_region | 89 | 9 | 76 |
| scrolling_bottom_small_region | 89 | 9 | 76 |
| scrolling_top_region | 125 | 9 | 76 |
| scrolling_top_small_region | 88 | 9 | 76 |

**Ghostty is 4 to 33 times faster on every row, and that is the renderer choice**: it is native code, and Tervin is
xterm.js in a web view. What it means in use: Tervin takes a build log at some 60 MB a second, where the lines are
what a build prints. The scrolling rows send lines of one character, half a million to the MiB. Nothing was found
that a person would wait for, so none of these rows has an issue of its own.

**What Tervin adds to xterm.** Taking it found one thing: the header that names the command above was looked up at
every scrolled line, among every command of the pane. It is now done once a batch, which took the six scrolling rows
from 156, 213, 130, 131, 176 and 130 ms to what stands above
(`the_header_is_looked_up_once_for_a_batch_of_output_and_not_at_every_line`).

**Memory for one pane with 10,000 lines**, as `footprint` counts it, twenty seconds after the last line: Tervin
213 MB over its five processes (141 of them the page), Ghostty 82 MB in one.

That is the release build behind a locked screen, where its page draws nothing. With the page drawing, by the e2e
build, and with more terminals of 10,000 lines each:

| Terminals | Tervin | Ghostty | Terminal.app |
|---|---|---|---|
| 1 | 510 MB | 82 MB | 102 MB |
| 10 | 927 MB | 498 MB | 229 MB |
| 30 | 1296 MB | 1422 MB | 518 MB |

Tervin's are tabs of one window and the sum of its own process and three of WebKit's; the other two opened a window
for each, and Ghostty was allowed 100 MB of scrollback a window so that it kept every line. One run each. Tervin
starts six times heavier, which is the web view and its graphics process (236 MB, and 249 with 30), and adds about 27
MB a terminal to Ghostty's 46. A few hundred MB is the price of the web view and is not a defect with an issue of its own.

What this does not cover:

- **The screen was locked.** Tervin's row is the e2e build, whose page counts as visible and draws; whether the
  other two drew is not known, and if they did not it flatters them.
- **The time from a key to its glyph was not measured**, in any of the three. It takes a screen recording, and none
  was made.
- **Memory with the terminals side by side** in one window was not taken, in any of the three.

## A process that holds an agent (#911)

What keeping a Codex Thread when Tervin closes costs. Taken on 28 December 2026 on an M5 Max with 64 GB and macOS
27.3.1, with a release build. **The agent was a scripted stand-in, never a real Codex**: the app-server the tests drive, in
Python, which answers at once. From `crates/tervin-app`, with the test binary the first command names:

```sh
cargo test --release -p tervin-app --test thread_held --no-run
TERVIN_MEASURE_HOLD=1 <that binary> what_a_holder_costs --nocapture
```

**Memory**, by the kernel's own count (`proc_pid_rusage`), 30 holders in each of two runs, 300 ms after their
launch:

| | Physical footprint, which Activity Monitor calls Memory | Resident size |
| --- | --- | --- |
| One holder, its agent quiet | 3.4 MiB (3.4 to 3.5) | 9.1 MiB (9.0 to 9.1) |
| One holder at its bound, 64 MiB of output nobody has read | 71 and 72 MiB | 77 and 78 MiB |

**A Thread's launch**, from the request to the session being ready: its worktree, the agent's start and its
handshake, and for a held one the holder's start and its record on disk. Thirty of each a run, turn about.

| | Without a holder, median | With one, median | More |
| --- | --- | --- | --- |
| First run | 293 ms (258 to 589) | 320 ms (259 to 633) | 27 ms |
| Second run | 256 ms (224 to 432) | 272 ms (230 to 475) | 16 ms |

The runs overlap and the machine was at a load of 21 to 33, so this says some tens of milliseconds and not which.

**What this does not cover**: a real Codex, whose start is most of a real launch; the agent's own memory, which is
the same held or not; a holder after hours of a long Thread; the window; a quiet machine; and the time a take-back
adds to opening Tervin.

## The Warden pipeline

What `node scripts/warden.mjs` costs without the steps that need a window or a model. Taken on 30 December 2026 on
an M5 Max with 64 GB and macOS 27.3.1, once, at a load of 12 to 50 from other builds, with part of the workspace already
built and `CARGO_BUILD_JOBS=3`. The times are the `run.json` the script writes:

```sh
node scripts/warden.mjs --suite vitest,cargo,convert,ingest,snapshot
```

| Step | Time |
| --- | --- |
| `vitest`, 9,201 tests in 595 files | 5 min 10 s |
| `cargo`, the build and 240 test binaries | 39 min 32 s |
| `convert`, `ingest` and `snapshot` together | under 3 s |
| The whole run | 44 min 43 s |

**What this does not cover**: the `e2e` and `agent` steps, which need the window; a quiet machine; and how the Rust step
divides between building and running, which its log does not say. The run was red: three Rust tests failed, and the
Rust log was not converted, because one test binary printed no result Warden can read. It prints one now.
