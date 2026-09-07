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
  `ui/src/design/fonts.css` declares `@font-face` only for the chrome's faces, so nothing
  the terminal needs is ever fetched. Confirmed behaviourally: exactly one `term.onResize`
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
numbers mean.** The v3 shell opens every launch on Board, and no pane mounts until the
Terminal surface is on screen, so the panes are asked for by clicking Terminal in the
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

`pnpm build` at the repository root, twice: once on `768f59c`, the commit before the split,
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
cut from `768f59c`, before the Agents surface had a folder, and rebased over the Agents landing
at `c2233ee`, which added that folder to the tree and put it behind an `import()` in the same
step. The before column is still `768f59c`'s, so the two columns differ by the Agents surface
as well as by the split; a before for this tree would be a build of `c2233ee` without the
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
| `DebugSurface` | `src/surfaces/debug/DebugSurface.tsx` | 14,464 | 4,824 |
| `ReviewSurface` | `src/surfaces/review/ReviewSurface.tsx` | 13,514 | 4,760 |
| `HistorySurface` | `src/surfaces/history/HistorySurface.tsx` | 11,929 | 4,117 |
| `LedgerSurface` | `src/surfaces/ledger/LedgerSurface.tsx` | 11,271 | 3,893 |
| all seven | | 236,765 | 67,073 |

`HistorySurface` also takes a stylesheet of its own, 1,261 raw and 496 gzip, which is not in
the CSS row above and arrives with it.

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

Form A is phase 2d's first prototype of the Block well: every Block drawn as a card out of
xterm.js decorations, one bottom-layer `backgroundColor` decoration per row of output, a
top-layer header portalled over the row the Block starts on, an accent bar the height of the
Block, and a curtain when it is collapsed. `ui/src/terminal/blockcards.ts` is the whole of
it and `docs/ARCHITECTURE.md` says where it sits.

Seven measurements were asked for. **Five were taken, two were not**, and this section says
which is which at the row rather than in a footnote. The scenarios are
`tests/e2e/well.e2e.ts`, the arithmetic and the file layout under them are
`tests/e2e/well.ts`, and `tests/e2e/well.test.ts` holds that arithmetic to its claims
without a window.

### How it was measured

`pnpm e2e:build`, then the `--features e2e` binary launched directly with a throwaway `HOME`
and `TAURI_WEBDRIVER_PORT` and driven over raw W3C WebDriver, exactly as the startup section
above describes. Apple Silicon, macOS 26.6.2, Darwin 25.6.0; dev profile, optimized with
debuginfo, not `--release`. `@xterm/xterm@6.0.0`. Built from `d50f577`. The pane's renderer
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

### The seven rows

| | method | reading |
|---|---|---|
| **(1)** the blur's frame cost over the WebGL canvas | `backdrop-filter` on and off under a streaming build | **not taken**: form A ships no glass panel, and all 16 ancestors of the terminal stack answer `backdrop-filter: none` in the running window |
| **(2)** the refresh walk per frame at 500 Blocks | two probe decorations bracketing `_doRefreshDecorations` | **0.67 ms** (0.57–0.70) at the 2,988 decoration elements 500 Blocks produce; **29.78 ms** (25.15–33.33) at 12,988 |
| **(3)** a translucent tint behind the glyphs | two frames and the pixels in them | the card's fill reaches the screen as `#12131A` under the glyphs; `allowTransparency` with an alpha background does **not** put a decoration element behind them |
| **(4)** selection, copy, search and IME under the header | four observations in the running window | copy **passes**, search **passes**, the IME view is **covered** by the header, and the drag is **not taken** |
| **(5)** reflow churn at 500 Blocks | `disposePathsOn` and `refreshPaths` timed either side of a column change | dispose **under 1 ms**, re-register **1 ms** (1–3), the reflow itself **18 ms** (4–52) |
| **(6)** 60 fps of `yes` at twelve panes | frame deltas over ten seconds | **not taken**: this window paints no frames to take deltas of. The pumped frames that carried work cost **1 ms** median and **32 ms** at worst |
| **(7)** the header's click reaching its button | a real click on the chevron, then the terminal's selection | **passes**: `aria-expanded` went true to false and the selection stayed empty |

### (1) There is no blur to time

The brief asked for the frame cost of `backdrop-filter` on the glass panel while a build
streams underneath. Task 2 did not build the panel, and the reason is three refusals already
in the tree: `app.zones.dom.test.tsx` walks the terminal stack's ancestors for
`backdrop-filter` by name, and `themes.ts` and `glow.css` both record that blur over a flat
background is invisible. What is behind the well is `--tervin-bg`, flat.

So the row is **not taken**, and the running window was asked to confirm the premise rather
than the premise being assumed: every one of the 16 ancestors of `[data-testid="pane-well"]`
answers `backdrop-filter: none`. Nothing is estimated here. If the panel is built, this row
is taken then.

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

### (3) The tint is a cell colour, and transparency does not move it

Two frames of the same screen, in `tests/e2e/baselines/well/`. They are evidence and not
baselines: nothing compares them and no run goes red because one changed. The README beside
them says so.

- `tint-as-a-cell-colour.png`, form A as built.
- `tint-behind-a-transparent-canvas.png`, the same screen with `allowTransparency` turned
  on, the theme's background carrying an alpha byte (`#0D0E1480`), and the card's decoration
  elements pushed behind the canvas at `z-index: -1`.

**As shipped, the fill reaches the screen exactly.** A pixel inside a tinted row, at a
column holding no glyph, reads `#12131A`, which is `--tervin-well-card` to the byte. The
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

- **Copy of the prompt row: passes, with a finding attached.** The buffer still holds
  everything: line 0 reads `tervin % printf 'under the header\n'`, line 1 reads
  `under the header`. But the card's own first row is line **2**, which holds the *next*
  prompt, so selecting the card's row copies `tervin % ` and not the command. The marker
  the `block://started` handler registers lands after the command's output rather than on
  its prompt row, because the shell's whole exchange arrives in one PTY read and the
  `term.write("", cb)` the marker is registered inside runs after all of it. **The header is drawn at the end of the
  Block, not at its start.** That is a defect in form A rather than in the measurement, and
  it is what the pictures in `tests/e2e/baselines/well/` show as well.
- **Search: passes.** ⌘F, the output's own text typed into the field, and the overlay
  answered `match`. Text under an opaque header is still found.
- **The IME composition view is covered.** It is present and active where an IME would draw
  it, at `z-index: 1`, on the same row as the header, which is at `z-index: 7` and opaque
  across the full width. So what is being composed is painted over. In the run before this
  one the marker landed a row earlier and the two did not overlap, which is the same defect
  as the first item seen from another side.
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

### (6) This window paints no frames, so there is no frame rate

The row asked for the fraction of frame deltas under 16.7 ms across ten seconds of `yes` in
twelve panes. **Not taken.** A hidden window is served no animation frame, so there are no
deltas to take a fraction of, and a number computed from the harness's own pumping would be
a property of the harness.

What was taken instead is the work a frame does under that load, and it is a floor rather
than a frame rate. Twelve panes, each running `yes tervin | head -n 100000` five times, with
forty frames pumped one round trip apart during each flood so the shells' output arrives
between them:

- Of forty pumped frames per run, **2 to 15 carried any work at all**; the rest found an
  empty queue, which is a frame that did not happen rather than a fast one. Idle, one frame
  in forty carried work.
- The frames that did carry work cost **1 ms** median across the five runs, with the
  per-run medians spanning 0 to 16 ms, and **the worst single frame was 32 ms**. The run
  before this one, whose floods overlapped more, saw 99 ms.
- The resident set went from 1,019,712 KiB with twelve panes idle to 1,419,632 KiB while
  flooding, across the same four processes.

**Two facts about the pane are findings rather than method.** A flush of the queue runs
*every* pane's pending render, so a frame here is all twelve terminals' rendering rather
than one. And after 100,000 lines per pane, the measured pane held **no cards at all**: the
`yes` output pushed all 10,000 scrollback rows past its Blocks, xterm disposed their
markers, and the registry let every card go, which is exactly what `openCard`'s
`start.onDispose` is for.

### (7) The chevron takes the click and the terminal keeps its selection

A real WebDriver click on the header's collapse control, which is the one interactive
element in the row. `aria-expanded` went from `true` to `false` and back on the second
click, `term.getSelection()` was empty before and after, and `document.elementFromPoint` at
the middle of the control answers the SVG inside the button rather than anything behind it.
**Passes.**

One observation beside it: no curtain element existed after the collapse, because the Block
was one row tall. `refreshCurtain` draws nothing for a Block that is only its own row, which
is correct, and the Block was one row tall because of the marker defect (4) records.

### What none of this covers

- **A window somebody is looking at.** Every figure here was taken on a window WebKit was
  not painting, with the frames pumped by the harness. The walk and the reflow are ordinary
  JavaScript and DOM work, and how much a real compositing pass would add to each of them
  is not measured anywhere here; row 6 is absent entirely for the same reason. **Every
  timing here is a floor**, and a run on an unlocked machine is what would put a ceiling
  on any of them.
- **This machine only**, one build, dev profile, and one pane at 72 by 16. A wider pane
  registers wider tints; it does not register more of them.
- **The scrollback and the cards are not separated** in the memory rows. A control run with
  `wellForm` on the other arm would separate them and was not taken.
- **Nothing here compares form A with form B**, which does not exist yet. That comparison
  is what the owner's choice rests on and it belongs to the task that measures the second
  prototype.
- **The glyph-edge half of row 3** is not answered, as that row says.
- **The pictures are evidence, not baselines.** Nothing compares them and no run goes red if
  they change.
