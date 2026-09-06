# Tervin v3: the live list

**This list is updated in the same commit as the work it describes, every time, with no
exceptions.** A session that ends without updating it has not finished. States: `open`,
`in progress`, `done <commit>`, `blocked <why>`. Numbers refer to sections of
`specs/2026-09-01-tervin-v3-glow-design.md`.

Last updated: 2026-09-06, by the session that gave Warden a picture of this tree; the Warden section below is that work, and everything above it is unchanged from 2026-09-03, after phase 2b's five tasks and their fix rounds: the shell is the design's. A 56px command bar with the wordmark, the tab row over the five and the design's own right cluster; a rail of twelve down the left at 64 or 220; the surface area between them; the status bar under the Terminal well; and toasts where the notice rail was. The footer dock, the status rail, the notice rail, the workspace frame and the application menu are deleted, the window minimum is the design's 1280 by 760, and Board is the surface the app opens on. `CLAUDE.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`, `docs/COMPONENTS.md` and `docs/ACCESSIBILITY.md` say what shipped. Four of the twelve surfaces are still not written and each says so on its own face; 2c re-composes the eight that are out of the Glow components.

Ten decisions are recorded rather than open. Glow's `panel2` is `#0E0F16`, a recess between the page and the panel, and not the `#171922` the task brief named, because that value made the status rail the brightest surface Glow writes and `never_makes_the_floor_the_brightest_surface_any_chrome_paints` forbids it; the reasoning is in `themes.ts` beside the token. `--statusrail-h` is 42 rather than the brief's 40, because the arithmetic the brief carried assumed a 3px dock padding and `.dock` declares `--sp-1`, which is 4. `--text-title` stays at 16, a rung the Glow scale does not name, because its three readers have no rung the design chose to move to and phase 2c owns them. `--h-56` is the top bar's own height, `--topbar-h: var(--h-56)`, after the first form of that commit defined the rung with no reader at all. `design/live.ts`'s `GRADIENT_AT_REST_SELECTORS` gained `.glow-bar-fill`, so a criteria meter carries the gradient at rest: it is what the element is, a proportion, in the way a primary button's fill is what that button is, and the list buys paint and never movement because `motion.test.ts` deliberately does not read it. `docs/INDICATION.md` §8 narrowed from "no progress bar, anywhere" to "none over work in flight" and names two exemptions per attribute, the criteria meter and the run timeline's slider value. The Glow pill's fill is 7.8% and not the 14% the task brief read off `#22D3EE14`: the trailing byte of an eight-digit hex is alpha, `0x14` is 20 of 255, and the design file wins on pixels. The graph node's active ring stays flat while its bloom is drawn, because `stroke` takes a paint and a CSS gradient is not one, and a `box-shadow` on a circle is a glowing square, so the bloom is a `drop-shadow` at the design's own 10px and alpha rather than one of the three glow tokens. The toast reads `lib/dwell.ts`, the notice rail's own rule moved out of `App.tsx`, so the product has one answer to how long a sentence it raised by itself stays: derived from the words with a 5s floor, where the design's toast says a flat 4. And the em-dash sweep was scoped rather than run whole: the census under `ui/src`, `crates` and `tests` is 10,540 lines in 545 files, almost all of it comment prose in crates this phase never opened, so what task 6 removed is the set the reviews named and no line this phase added carries one.

Seven more decisions were recorded in 2b rather than left open. `deferralTarget`'s basis moved to the inspector's arm: its `inspectorForceClosed` gate was a proxy for `NARROW`, `NARROW` is gone, and the queue's arm now rests on the fact it always really had, that the queue is mounted on Agents and nowhere else. The toast host carries the notice rail's own growth bound, `max-height: 25vh` with `overflow-y: auto`, because a stack anchored to the bottom of the window grows upward and rows past the top of it are unreachable by anything at all. The waiting chip is retired rather than moved: its count is the bell's badge and its sentence is the top bar's live region, which never moved, and two amber counts in one bar would be two answers to one question. The wordmark ships with its near-black ground keyed out and no blend mode, and **under Paper it draws pale**, because the art is light-on-dark and a Paper export is a design asset this tree does not have. The mark's one call site is the identity menu's footer at 16, because the lockup is the wordmark image alone as the design's own header is, and that image already has the T in it. The twelve e2e visual baselines were deleted rather than re-recorded: every one pictured a band this shell no longer draws, six of them at a width the window no longer permits, and re-recording needs a built window under WebDriver, so **2d records them at 1280 and 1440** in the measured run that needs one anyway. And the top bar's control count in `tests/e2e/visual.e2e.ts` is **eleven derived from what `shell/TopBar.tsx` renders**, not eleven observed; the comment says so at the line and it fails legibly the first time the harness runs.

**Two defects the 2a preview showed are older than this phase, and 2b answered one of them.** The console error `undefined is not an object (evaluating 'this._renderer.value.dimensions')` is xterm's own, named and caught in `TerminalPane.tsx`'s `safeFit` since the first commit in this repository; it belongs to **2d**, which replaces the renderer ladder and takes xterm to 6.0. A `<button>` nested in a `<button>` was reported in the running window at `86bfacb` and was not reproducible from the suite. It belonged to **2b**, which replaced the furniture that drew it, and 2b's answer is now a test rather than a memory: `nests_no_control_inside_another_control_on_any_surface` in `accessibility.dom.test.tsx` walks the whole document on each of the twelve surfaces, finds none, and counts what it walked against a floor of 100 so an empty answer cannot come of a shell that failed to mount. 459 is what one run counted, not what the test asserts: a floor well under the count the twelve surfaces draw fails on a broken walk rather than on a surface losing a control. Neither defect was a Glow component.

**The pixel authority arrived on 2026-09-02** under `specs/assets/claude-design/`: `Components.dc.html` is the component sheet of design update 3 section 1, `Tervin.dc.html` is the five-surface redesign with the launch modal, palette, dock and toasts, `tervin-logo.png` is the wordmark it draws, and `support.js` is the canvas runtime the two files render through (generated, not a design). Per spec section 1 those two files now win on pixels; the specification wins on facts. The Nocturne bundle in the same project is a different design system and is not imported.

## Phase 1: deletions and the private repo (spec 12)

Phase 1 verified 2026-09-02: `cargo test --workspace --no-fail-fast` reported 1973 passed, 0 failed, 0 ignored over 75 `test result` lines; `pnpm exec vitest run` reported "Test Files  282 passed (282)", "Tests  3874 passed (3874)"; typecheck clean, clippy clean, fmt clean. `docs/test-counts.json` records both halves.

- [x] Repository made private. done, 2026-09-01, `gh repo edit`.
- [x] Homebrew distribution, release and pages pipelines, site, installer, `ci.autotag` test, the version anchor moved to Cargo.toml, six notices reworded. done, 2026-09-01, "The distribution surface goes".
- [x] Onboarding flow and its IPC. done, 2026-09-02, "The onboarding flow goes, and first run is an ordinary launch".
- [x] Remote integration installer and the consent-exception paragraph in CLAUDE.md. done, 2026-09-02, "The remote installer goes, and the consent rule names one exception".
- [x] Update checking and the AppMenu row. done, 2026-09-02, "Update checking goes, and the network table has six rows".
- [x] First-run capability disclosure paths in `disclosure.ts`. done, 2026-09-02, with the onboarding commit: `disclosure.ts` held no first-run path, only the level vocabulary the rail and Settings read; the one first-run note was inside `Onboarding.tsx` and went with it.
- [x] Theme import from terminals and images. done, 2026-09-02, "Theme import from terminals and images goes, and the palette reader with it".
- [x] Unicode picker and `unicode-table.ts`. done, 2026-09-02, "The Unicode picker goes".
- [x] Serial port paths in `session-manager`. done, 2026-09-02, "Serial ports and zellij go, and tmux keeps the multiplexer row".
- [x] zellij integration and its palette rows and CLAUDE.md paragraph. done, 2026-09-02, same commit.
- [x] `ROADMAP.md` marked superseded by this specification. done, 2026-09-02, "ROADMAP.md says it is superseded".

## Phase 2: the design system and the shell (spec 4, 5, 11, 15)

Phase 2 runs as four parts, each with its own plan under `plans/`, each executed task by task with a review per task and a whole-branch review at the end, all on the branch `v3-phase-2`.

### 2a: the design system (plan `2026-09-02-v3-phase-2a-design-system.md`)

The tokens, the three chromes with Glow as the default, one geometry, the motion table, and the Glow component library with a test per state. Nothing here is mounted on a surface: the app shows Glow's colours on the old furniture until 2b.

Phase 2a verified 2026-09-02: `cargo test --workspace --no-fail-fast` reported 1973 passed, 0 failed, 0 ignored over 75 `test result` lines, which is the Rust floor to the test and the binary, since nothing under `crates/` changed in this phase and the run is the claim rather than a check of a change; `pnpm exec vitest run` reported "Test Files  310 passed (310)", "Tests  4257 passed (4257)", 383 above the recorded floor, and `docs/test-counts.json` was re-recorded with it; `pnpm typecheck` clean over both projects; `cargo clippy --workspace --all-targets` clean, no warning and no error; `cargo fmt --check` clean; `pnpm lint` reported 0 errors and the three pre-existing `exhaustive-deps` warnings, under the configured maximum of four; the twelve document readers, `docs.claudemd`, `docs.readme`, `docs-consistency`, `docs.evidence`, `docs.chords`, `docs.security`, `docs.cratemap`, `docs.citations`, `docs.references`, `design-doc`, `emdash` and `prose`, reported 113 passed over 12 files against the rewritten documents; the NUL-byte sweep named only `ui/src/lib/markdown.test.ts`, which is the deliberate case. Nothing was rendered: no claim about a pixel, a resolved colour or a duration on screen has been observed in this phase, which the task reports state per task.

The whole-branch review then found seventeen things to fix and one commit landed all of them, "The documents describe the tree that shipped, every chrome is asserted, and the stop rule reaches a descendant". Re-verified 2026-09-02: `pnpm exec vitest run` reported "Test Files  310 passed (310)", "Tests  4303 passed (4303)", 46 more than the phase left, and `docs/test-counts.json` was re-recorded at that number; `pnpm typecheck` clean over both projects; `pnpm lint` reported 0 errors and the same three pre-existing `exhaustive-deps` warnings; and the em-dash count over every added line of `git diff ef76755` was 0. No Rust changed, so no cargo command was run and the Rust figures above are the phase's, not this commit's. The defect worth naming is the third one: the reduced-motion block stopped a live element and not the loop on its child, and both scans called it stopped because both paired a loop with a stop by substring. `base.css` now writes each state as `S` and as `S *`, `design/live.ts` owns the matcher both scans ask, and `accessibility.dom.test.tsx` mounts a live pill to check it. Still nothing rendered.

- [x] `ChromeTokens` superset with glass, gradient, glow, scrim, diff, role colours, elevations, radii. done, 2026-09-02, "Glow is the third chrome and the default, and the token table says what the flat chromes fill in".
- [x] Glow component library in `ui/src/design/glow/`, every component of spec 4.2 in every state of the matrix, one dom test each. done, 2026-09-02, "The Glow composites: select, modal, toast, table, tabs, rail, top bar, stat chip, graph, timeline, chart and diff". Two commits: task 4 landed `glow.css`, the icon set, the sparkline port and twelve primitives, in "The Glow primitives: twelve components, each with every state and a test of it"; task 5 landed the twelve composites, the toast store slice in `ui/src/lib/toasts.ts`, and `dagre` as the one dependency the plan adds. Six decisions were recorded rather than left open. `design/live.ts`'s `GRADIENT_AT_REST_SELECTORS` gained `.glow-bar-fill` as a third entry, argued there, and the run timeline's elapsed portion wears that class rather than the list gaining a fourth. `docs/INDICATION.md` §8's "no progress bar, anywhere" narrowed to "over work in flight" and now names two exemptions per attribute: `Bar`, and `Timeline`'s slider value, which is a position the reader set rather than a claim about work. The helper module is `sparkline-path.ts` rather than the brief's `sparkline.ts`, because on a case-insensitive filesystem `./Sparkline` resolves it before `Sparkline.tsx`. `design/overlays.test.ts` now names two overlay cards rather than counting one, because the Glow modal is the vocabulary that replaces `.overlay-surface` and both stand until the last legacy dialog moves. The graph node's spring is a `cubic-bezier` that overshoots once, because CSS has no spring and the design's damping figure has no CSS form. And the toast reads `lib/dwell.ts`, which is the notice rail's own rule moved out of `App.tsx`, so the product has one answer to how long a sentence it raised by itself stays: derived from the words with a 5s floor, where the design's toast says a flat 4.
- [x] Glow chrome in `themes.ts`, default; Paper and Graphite set the new tokens to none. done, 2026-09-02, "Glow is the third chrome and the default, and the token table says what the flat chromes fill in".
- [x] `chrome.test.ts` live-state clause; `design-doc.test.ts` third column; DESIGN.md colour table. done, 2026-09-02, "Glow is the third chrome and the default, and the token table says what the flat chromes fill in".
- [x] Six control heights, five radii and the Glow type scale, shared by the three chromes. done, 2026-09-02, "One geometry for three chromes: six heights, five radii, the Glow type scale".
- [x] `motion.test.ts` rewritten per spec 4.3; DESIGN.md Interaction table. done, 2026-09-02, "Motion is a table with a 400ms ceiling, and a loop runs only on something live".

### 2b: the shell (plan `2026-09-02-v3-phase-2b-shell.md`)

Twelve surfaces in one list drawn as a tab row and a rail, the 56px top bar with the mark and the right cluster, toasts in place of the notice rail, the status bar under the well, the dock and the workspace frame gone, Board as home. The first commit where the app looks like the design.

Phase 2b verified 2026-09-03: `cargo test --workspace --no-fail-fast` reported 1976 passed, 0 failed, 0 ignored over 75 `test result` lines, which is a check of a change rather than a floor to the test, since `git-service/src/identity.rs` and the `git_identity` command landed in this phase; `pnpm exec vitest run --maxWorkers=4` reported "Test Files  317 passed (317)" and "Tests  4429 passed (4429)", and `docs/test-counts.json` was re-recorded at both halves, the UI floor rising by 1 and the Rust floor unchanged; `pnpm typecheck` clean over both projects; `cargo clippy --workspace --all-targets` clean, no warning and no error; `cargo fmt --check` clean; `pnpm lint` reported 0 errors and the three pre-existing `exhaustive-deps` warnings, under the configured maximum of four; the twelve document readers, `docs.claudemd`, `docs.readme`, `docs-consistency`, `docs.evidence`, `docs.chords`, `docs.security`, `docs.cratemap`, `docs.citations`, `docs.references`, `design-doc`, `emdash` and `prose`, reported 118 passed over 12 files against the rewritten documents; the NUL-byte sweep, run under `bash`, named only `ui/src/lib/markdown.test.ts`, which is the deliberate case.

The whole-branch review then found eleven things to fix and one commit landed all of them, "The sentences say what the shell does, the orphaned badge rule goes, and the sparkline takes the design's gradient". Re-verified 2026-09-06: `pnpm typecheck` clean over both projects; `pnpm exec vitest run --maxWorkers=4` reported "Test Files  317 passed (317)" and "Tests  4431 passed (4431)", 2 above what the phase left, and `docs/test-counts.json` was re-recorded at that number; `pnpm lint` reported 0 errors and the same three pre-existing `exhaustive-deps` warnings, under the configured maximum of four; and the em-dash count over every added line of `git diff 3add102` was 0. No Rust changed, so no cargo command was run and the Rust figures above are the phase's, not this commit's. Two of the eleven are worth naming. The band's docblock and its test both said the inspector toggle was the only control in a band that draws three, and the test passed because its fixture had no Thread and no way back, which is a claim that was never exercised rather than one that decayed. And the token sparkline was stroked flat on the argument that no chrome writes a gradient a stroke can read; the mark had already answered that with a `<linearGradient>` of two token stops, and the sparkline is drawn only while a running Thread reports tokens, so the blend is a state rather than decoration. Still nothing rendered.

**The suite was run whole twice at `--maxWorkers=4` and both runs were green over all 317 files**, which answers the one thing task 3's fix round left open: an un-parallelised recording run there reported a single failure that two later runs did not reproduce, and it did not reproduce here either. Nothing was loosened to get that answer, and no file is named as a flake to watch. What starves the suite is established rather than mysterious: task 4's three runs against a load average of 51 and 70 timed out workers at 416 to 921 seconds with no assertion failure, and every named file passed in milliseconds alone.

**`tests/e2e` was typechecked throughout 2b and never run.** It drives an assembled application through WebDriver and there is no built window here, so every claim in that lane is a compile and a reading rather than an observation, including the top bar's derived control count of eleven. `tests/e2e/baselines/` is empty and its README says what 2d records into it. Nothing in this phase was rendered: no claim about a pixel, a resolved colour or a duration on screen has been observed, with the single exception task 5 records, the 1024px icon and the two wordmark previews, which the controller and the implementer each opened.

- [x] `SURFACES` to twelve with the `tab` flag; tab row; rail with collapse; keymap chords. done. The list, the flag and the chords landed 2026-09-02, "Twelve surfaces in one list, and every chord and document that names them moves with it"; the frame that draws both renderings landed 2026-09-03, "The shell is a 56px bar, a rail of twelve and the surface, and the dock and the frame go". That commit is also where the footer dock, the status rail, the `.workspace-frame` and the notice rail were deleted, where the toast host was mounted, and where the window minimum became the design's 1280 by 760, which made `NARROW = 860` unreachable, so the two-column collapse it chose went with it rather than being kept as dead code.
- [x] Top bar: default agent and model chip, git chip, token sparkline, health dot, bell, identity. done, 2026-09-03, "The top bar's right cluster: what a launch will use, the branch, tokens where reported, the daemon's state, what is waiting, and who you are". Six components under `ui/src/shell/`, one Rust command (`git_identity` over `git-service/src/identity.rs`) and one store slice (`costSeries`, deltas bounded to sixty points). The waiting chip and the application menu went with the pre-v3 controls: the bell's badge is the count and the identity's menu holds `AppMenu`'s rows. `design/columns.test.ts` reversed the assertion it asked to be reversed: the design's 480px pill fits at 1440 now that the cluster's names elide. The design's amber *reconnecting* is not drawn: nothing in this tree observes a reconnection.
- [x] The mark: `Mark.tsx` from `assets/tervin-mark.svg`; app icons regenerated. done, 2026-09-03, "The mark is the two-bar T, and the app icons are regenerated from it". The two bars in the asset's own 64-unit box, filled with a `<linearGradient>` of `--tervin-role-coder` and `--tervin-accent` because an SVG fill cannot take `--tervin-gradient`'s string, and a blurred copy underneath whose opacity is two new chrome tokens: `--tervin-mark-glow` at 0.9 under Glow and 0 under the flat chromes, `--tervin-mark-glow-hover` at 1 and 0. Two rather than the one the plan named, because a literal `1` on the hover would light a glow under a chrome that has none. The text wordmark went for the design's `tervin-logo.png` at `--wordmark-h`, which took `.lockup`'s accent and its gap with it, and the icons were rendered through `qlmanage` and `sips` with the command recorded in `docs/DESIGN.md`. Fix round 1 landed the rest: the asset ships with its near-black ground keyed out, alpha from the brightest channel above a 24/255 floor and colour un-premultiplied against black, so it draws under every chrome with no blend mode, where `mix-blend-mode: lighten` had kept the page and lost the whole wordmark under Paper. **Under Paper it draws pale**, because the art is light-on-dark, and what would fix that is a Paper export from the design source that this tree does not have. The lockup is the image alone, as the design's header is, so the mark's one call site is the identity menu's footer at 16 beside the version; `mark.dom.test.tsx` binds the component to `assets/tervin-mark.svg` in both directions.
- [x] Status bar under the Terminal well: `ui/src/shell/StatusBar.tsx`, the pane's facts derived on render, a field with nothing behind it drawing no element. done, 2026-09-02, committed 2026-09-03, "The status bar under the well carries the pane's facts, and draws nothing it did not observe". Built before task 2 by the controller's ruling, so the rail and the dock drew the same facts until task 2 removed them; task 2 also gave the band the `contentinfo` landmark the rail carried, and made the thread-state field the route into the Thread the pane is running. Three of the design's fields are not drawn and each says why: the runtime and package-manager versions have no source in this tree, and CPU and RAM are phase 5's `system_load`. The isolation indicator reads `Worktree` from the Thread's placement, and nothing at all where the runtime reports working outside it.
- [x] `TasksSurface` retired: background tasks stay in the Deck, `.tervin/` workflows move to Board automation. done, 2026-09-02, "Twelve surfaces in one list, and every chord and document that names them moves with it".

### 2c: the surfaces (plan `2026-09-02-v3-phase-2c-surfaces.md`)

Every existing surface re-composed from the Glow components, one folder each, and the code split measured.

- [x] One clock in `ui/src/lib/time.ts` and one change marker in `ui/src/lib/changekind.ts`, where there were six formatters and three tables. done, 2026-09-06, "One clock and one change marker, where there were six and three" (implemented by Codex from the controller's brief, reviewed and integrated by the controller).
- [x] Every existing surface re-composed from the Glow components, one folder each under `ui/src/surfaces/`. done 2026-09-06: Review landed 2026-09-06, "Review is a tab row over the Changes tab, and its rules live in one hook", and Ledger the same day, "Ledger is a Table under its seal, and its wording test is unchanged" (both Codex, from the controller's briefs), and Settings the same day in three commits ending "The controls in Settings are Glow's, and the derivations are the hook's" (Opus; its first round ported the shell controls and the fix round converted them); History and Debug the same day, "History is a switch, chips and session panels over one hook" and "Debug is chips over a log Table and a diagnostics Panel, and its rules live in one hook" (both Codex, each with a fix commit after review); Terminal the same day, "Terminal is three columns: Threads, the well, and the dock" (Opus, with a fix commit after review and one integration commit); Agents the same day, "Agents is an inbox over a table, and a deadline is a kind" (Opus, with a fix commit after review, one integration commit and a correction to the reachable test the rebase had broken, 47b40be). What the seven replaced stays on disk until the retirement task below.
- [x] Code-split surfaces with `React.lazy`; bundle evaluation measured before and after. done, 2026-09-06, "Surfaces load when opened, and the bundle's first evaluation is measured" (Opus). Seven modules behind `import()` under one `Suspense` drawing `null`; first-load JavaScript 2,255,393 raw bytes to 2,026,955, with 236,765 in seven chunks fetched when a surface is opened. Those are `docs/PERFORMANCE.md`'s re-measured figures; the 2,078,179 and the six chunks this line used to carry were the pre-rebase reading, taken before the Agents landing added a seventh module. Two exceptions, each with its reason in `app.codesplit.test.ts`: the Terminal, which is never unmounted and is a sibling of the boundary rather than a child of it, and `UnbuiltSurface`, which draws the four unwritten surfaces and so has to be in the chunk that draws the first frame. Agents was a third until the rebase gave it a `ui/src/surfaces/` folder and an `import()` in the same step. The launch measurement is **not taken**: it needs the built window, and `docs/PERFORMANCE.md`'s new section says so where the row would be, for 2d's measured run.
- [x] Finding 1 (from the first rendered picture): the shell was 1620px wide at every window width and the timeline spilled past its track; fixed in "The shell is never wider than its window, and the bar gives way in the design's order" and "The timeline's playhead layer never leaves its track", measured by `tests/e2e/shell-width.e2e.ts`.
- [x] Retire the v2 surface vocabulary and settle the leftovers the per-surface reviews deferred. done, 2026-09-06, in three commits: "The old surface vocabulary is retired, and every reader has moved" (seven components deleted, `Surface.tsx` reduced to the two Specs still reads, the dim-control census widened to `surfaces/` and re-counted), "One Empty census, and one doc comment per Glow prop" (four conventions collapsed into one table and one matcher, eight prop tests added, and the deferred caps, the diff gutter, the table layout, the filter badge, the disclosures' `controls` and the one deadline module settled), and "The documents name where each retired rule went" (Opus).
- [x] The lint gate green again: eight react-hooks/exhaustive-deps warnings against a ceiling of four, none wanting a wider array. done 2026-09-06, "Eight warnings, four shapes: none of them wanted a wider array" (Sonnet).
- [x] The whole-branch review's seven findings: two tests' prose, the observed suffix into the Terminal hook, four documents describing the tree before the rebase, the Layout section naming `ui/src/surfaces`. done 2026-09-07, "Review's and Ledger's tests say it in sentences, and the observed suffix is the hook's" and "The documents describe this tree rather than the one before the rebase" (Opus).
- [x] Findings 2 to 6, from the first full e2e run under this shell (the Warden pipeline ran it): the dock's Live pill pulsing while nothing was in flight, the harness asking Escape to close a surface, the visual harness naming surfaces by copies, a restore counted before anybody looked at the well, a collapse claim printing pixels alone. done 2026-09-07, five commits from "The dock's Live pill is a mode, and only the fleet may make it pulse" to "Review round 1: the surface routes are derived, a binding has no window scope, inFlight is tested" (Opus). Two e2e cases still fail and say why: the twelve visual baselines are not recorded yet (the baseline run is the next step), and the well-floor share on a pane narrowed by the Threads column and the dock is unsettled and goes to the owner.
- [x] The notice's Dismiss carries `data-testid="notice-dismiss"` again, the name two e2e helpers dismiss it by, lost when the notice became a Glow `Toast`. done 2026-09-07, "A notice's Dismiss carries the name the harness dismisses it by" (the controller).

### 2d: the terminal well (plan `2026-09-02-v3-phase-2d-terminal-well.md`)

xterm.js 6.0 and the renderer ladder, then the two forms of the Block well built and measured, and the owner choosing between them on the numbers.

- [x] xterm.js to 6.0; `renderer.ts` ladder becomes webgl then dom; addons re-pinned. done, 2026-09-07, "xterm.js 6.0, and the ladder is webgl then dom" (Opus). Six addons pinned exact at the versions published from the 6.0.0 tag, all six carrying its git head `f447274`; `@xterm/addon-canvas` removed because it published nothing from that tag and its last release declares xterm.js 5 as a peer, which is the whole reason the middle rung went. Three consequences no typecheck could name, each argued in the commit: `restoreScrollBarWidth` is dead because `FitAddon` reserves a fixed 14px now instead of measuring a `Viewport` that no longer exists, so the well is a pixel wider and the inspector's threshold moved 1112 to 1111; the well's background and its scrollbar moved from `.xterm-viewport` to the scrollable element that replaced it, taking four stylesheet rules with them into `toXtermTheme`; and a wheel now fires `onScroll` like the keyboard does, so the pane's second listener is gone and `a_wheel_scroll_reaches_the_strip_the_same_way_the_keyboard_does` drives a real wheel event where the old claim could only count listeners. `term.open` re-measured at five and twelve panes in `docs/PERFORMANCE.md`: 2.8 ms and 2.1 ms a pane, medians of five launches, so the growth the 5.5 row recorded is gone, and the section says the method cannot separate that from `openDetached`.
- [ ] Terminal well form A: per-row bottom decorations, portal-hosted header per Block, cyan path decorations, glass panel around the well. open.
- [ ] Form A measurements into PERFORMANCE.md: blur frame cost under a streaming build; 10,000 per-row decorations and the `handles.marks` bound; translucent tint under glyphs; selection, copy, search and IME under the overlaid header; reflow churn; 60 fps of `yes` at twelve panes. open.
- [ ] Terminal well form B: one xterm instance per finished Block, live shell in the last; measured for mount cost, vi-mode scrollback, search, reattach replay, mid-Block TUI. open.
- [ ] Both forms shown to the owner running; the owner chooses; the choice and its numbers recorded in DESIGN.md and PERFORMANCE.md. open.
- [ ] Rust-owned grid: only if both forms fail the look; then its own phase, planned separately. open.

## Phase 3: the work model and the board (spec 7, 8, worktree tier of 9)

- [ ] `tervin-core/src/work.rs` vocabulary. open.
- [ ] `crates/tervin-work`: specs, tasks, transitions, roles, gates, verdicts, named in ARCHITECTURE.md. open.
- [ ] `block-engine/src/spec_file.rs` read-only parser under the no-write guard; raw lines kept. open.
- [ ] SQLite tables of spec 8.3 and the `runs` columns. open.
- [ ] IPC of spec 8.5 for specs, tasks, launch (worktree), verdicts, roles, runs; `api.ts` callers. open.
- [ ] `ui/src/lib/board.ts` mirror and `board.transitions.test.ts`. open.
- [ ] Board surface: stats strip (three default chips), three columns, card, drag rules, kebab, empty state. open.
- [ ] Specs surface: rows, expansion, questions, criteria, traceability, Approve spec. open.
- [ ] Launch modal with the worktree tier, model list with runtime rows, role, verdict toggle, cost basis. open.
- [ ] Verdict bar in Review Changes; Approve and merge. open.
- [ ] Runs surface: list and trace with observed labels; Copy as Markdown; Verify chain. open.
- [ ] Plan surface folded into Specs' proposed tasks. open.

## Phase 4: isolation and providers (spec 9, 7)

- [ ] `agent-runtime/src/isolation.rs`: container and gVisor wrappers; `isolation_probe`. open.
- [ ] docker and runsc discovery through `binaries`; Settings Isolation defaults with image and mounts. open.
- [ ] Mounts recorded in the Ledger row. open.
- [ ] `models.rs` provider to runtime table and its test. open.
- [ ] Provider keys, Test connection, the Local row listing discovered endpoints. open.
- [ ] Real-docker tests with return-early skips. open.

## Phase 5: the live picture (spec 6)

- [ ] `fleet_graph` and `fleet_events_since`; graph component with Threads and Roles views; observed edges only. open.
- [ ] Timeline with replay, Live and Scrubbed. open.
- [x] Agents table with inbox and deadline kinds. done 2026-09-06 in phase 2c, "Agents is an inbox over a table, and a deadline is a kind" (`ui/src/surfaces/agents/`); what phase 5 adds is the roles column once roles exist.
- [ ] Overview surface. open.
- [ ] Insights surface with `insights_series`. open.
- [ ] Configurable stat chips: Cost this week, Average cycle time. open.
- [ ] Status bar with `system_load`, machine and agents' share. open.

## Phase 6: the coordinator and dispatch (spec 7, 9)

- [ ] Coordinator: supervised multi-agent, plan gate, handoff rules, subagent policy. open.
- [ ] Board automation rules with loop guard. open.
- [ ] Dispatch sources: failing test, trigger, selection, issue. open.
- [ ] Port isolation with `PORT` and `TERVIN_PORT`. open.
- [ ] Shared-resource warnings. open.

## Phase 7: Review in full (spec 10)

- [ ] Commit graph. open.
- [ ] Three-way merge editor. open.
- [ ] Interactive rebase through `GIT_SEQUENCE_EDITOR`. open.
- [ ] Blame naming the agent and Task. open.
- [ ] Stashes. open.
- [ ] Pull requests through the GitHub App, with the network notice. open.
- [ ] Launchpad. open.
- [ ] Conflict prevention: `overlap_report` on card, Changes and Thread panel. open.

## Phase 8: knowledge, memory, connect, Team (spec 9)

- [ ] Knowledge in `file-index`: chunking, FTS5, `sqlite-vec`, embeddings through the local adapter, RRF fusion. open.
- [ ] `knowledge_search`, `memory_append`, `memory_list`, `fleet_status` on `tervin mcp`. open.
- [ ] `.tervin/memory/<project>.md` rendering. open.
- [ ] `crates/tervin-connect`: GitHub (token and App), Slack, SMTP, seven tracker syncs, each with `test()`, a state row and what it sends. open.
- [ ] `prices.toml` with the as-of date and the ninety-day staleness test. open.
- [ ] Notification matrix and the bell's list. open.
- [ ] Identity: OIDC and SAML sign-in, SCIM on the daemon, RBAC roles onto Rules policy; Partial until observed. open.
- [ ] `capability_surface.rs` walks every new declaration. open.

## Warden

Warden is the owner's QA platform, in a separate repository, and until 2026-09-06 it had no
true picture of this tree: it ran its own Playwright suites against a URL and Tervin has
none. Warden's side of the work is on its branch `webdriver-engine` and `tervin-reality`
(a W3C WebDriver engine that names elements by XPath and requests its viewport in CSS pixels
whatever unit the server speaks; `warden convert` for vitest, cargo and the wdio reporter;
`warden ingest` folding one invocation into one execution with provenance on each test;
`warden agent` walking a journey with a screenshot per step; the dashboard drawing a real
store's run, media and findings and saying in words what the store lacks), reviewed and
re-reviewed per task, not pushed. The honest list of what Warden still cannot say about
this tree is in `docs/TESTING.md`.

- [x] `scripts/warden.mjs`: seven steps, each skippable with `--suite`, feeding the three
      suites, the requirements and one journey into a local Warden store and the
      dashboard's snapshot. `ui/src/lib/warden-pipeline.test.ts` drives it as a process.
      done 2026-09-06, "One command gives Warden a picture of this tree, and says what it
      cannot see" and "The pipeline builds what it launches, and empties what it re-derives"
      (Opus), and run end to end on 104778d the same night: vitest 4,718 and cargo 1,976
      passed, 13 e2e spec reports (14 failures, which became findings 2 to 6 above), 15
      CTRF files ingested as one execution linking all 22 requirements, 8 of 8 journey steps
      with 9 screenshots, and the dashboard read at localhost:3001 showing this tree's run
      with the gate held on the e2e failures.
- [x] `tests/e2e/warden-reporter.ts`, `.warden/requirements.yaml` and `.warden/cuj/surfaces.yaml`. done 2026-09-06, "Warden reads this tree: a wdio reporter, the requirements, the journey, the config" and "The requirements name the scenarios they hold, and the journey clicks a fixed name" (Opus).
- [x] `warden.config.ts` gains the browser engine, the two viewports, the store path and the journey directory. done 2026-09-06, in the same two commits.
- [ ] Run the pipeline on the merged `main` after the 2c merge and keep the dashboard served for the owner; then the two Warden follow-ups the run showed (the verdict card prints a whole stack trace where its first line and a disclosure would do; the results list draws all 6,748 rows where a page or a cap with a sentence would). open.

## Cross-cutting, every phase

- [ ] `docs/PERFORMANCE.md` gains a row for every measurement the spec names. open.
- [ ] `docs/ARCHITECTURE.md` names every new crate and module. open.
- [ ] `docs/DESIGN.md` carries the Glow column, the motion table, the mark. open.
- [ ] `CLAUDE.md` surface count, consent exceptions, status. open.
