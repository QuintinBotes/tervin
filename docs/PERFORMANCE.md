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
  `@xterm/xterm`, which nobody has patched.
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
