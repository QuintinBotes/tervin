# What was and was not seen

One section per phase. A claim about pixels is here as seen, or as not seen.

## Starting line (T003)

This file did not exist when phase 1 began, and the tree holds no screenshots from before
the redesign. What was measured on 2026-11-15, on `redesign-shadcn` at `c474b93`, before
any change:

- `pnpm exec vitest run --maxWorkers=4`: 5,469 passed, 1 failed, 383 files. The failure is
  `tests/e2e/app-launcher.test.ts`, which fails on this machine for a reason outside this
  work.
- `pnpm exec vite build`: 68,906 bytes of CSS, `ui-dist` 2,776 KB.

`pnpm typecheck`, `pnpm lint` and `cargo test` were not run before the first change, and
no screenshot of Terminal, Board, Agents, Review or Settings was taken. So T019's
comparison has no "before" picture; the other tree, which is still on the old interface,
is the thing to compare against.

## Phase 1: foundation

### Gates (T018), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,506 passed, 1 failed (the known one), 388 files |
| `pnpm typecheck` | clean |
| `pnpm lint` | clean |
| `pnpm exec vite build` | succeeds; 136,581 bytes of CSS, `ui-dist` 2,936 KB |
| `cargo test -p tervin-app --no-fail-fast` | 868 passed, 0 failed, 49 test binaries. Run after the icons changed; `--workspace` was not run |
| `cargo fmt --check` | red on `crates/tervin-core/src/ids.rs` and `work.rs`, neither touched by this phase (rustfmt 1.100.0) |
| NUL-byte sweep, with `bash`, 820 files | only `ui/src/lib/markdown.test.ts`, which `CLAUDE.md` names as expected |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no file under `crates/` changed but the icons |

### Checked without the window

- The old stylesheets reach the page unchanged. The contents of `@layer legacy` in the
  built CSS are byte for byte what the old build emitted, in the same order (68,118 bytes,
  font faces aside). This is a comparison of two builds, not a reading of the source.
- Every `url()` in the built CSS is one of nine `/assets/*.woff2` files. No stylesheet
  names a remote host.
- No utility Tailwind emits has the name of a class the old sheets or xterm.js use, and no
  keyframe name is declared twice. A test builds the app to check both.
- No contrast pair in either theme is under 4.5:1 (twelve pairs each).
- The 128x128@2x icon was opened and is the new mark on a rounded dark square with a
  transparent margin.

### Not seen (T019)

The window was not opened at any point in this phase: a dev app from the other tree holds
the dev port. `pnpm app:build` was not run, so the Dock icon was not seen. The web
inspector's network panel was not read.

What a person should look at first, in this order, each against the app built from the
other tree:

1. **The terminal's scrollbar**, in a pane with scrollback, while scrolling and at rest.
   It is the element Tailwind was restyling before its scan was confined, and nothing but
   a look confirms it is back to what it was.
2. **The file editor's focus ring.** Open a file, click into it: the ring should be the
   2px accent ring, not CodeMirror's dotted grey one. This is the one old rule that had to
   be restated outside the layer.
3. **Every surface under Glow and under Paper**, for anything that moved. The old sheets
   are the same bytes, but they are now in a cascade layer, and a library that injects its
   own CSS (CodeMirror, xterm.js) now outranks them wherever both set a property. One such
   rule was found by reading; the window is the check that there is no second.
4. **The quick terminal** (its own window). It now loads `glow.css` and the surface sheets,
   which it did not before.
5. **History.** Its stylesheet used to arrive with its lazy chunk and now loads at launch.
6. **The web inspector's network panel** on launch: nothing should leave `tauri://` or
   `ipc:`. The four Inter files should not be requested at all yet, because nothing draws
   in Inter in this phase.
7. **The Dock icon**, after `pnpm app:build`.

### Open, for the owner

- **The command palette will not be shadcn Command.** `cmdk` depends on four Radix
  packages, which is the plan's fallback 3. The brief names shadcn Command.
- **shadcn's registry now imports `cn` from an npm package of that name.** It was declined
  in favour of `clsx` and `tailwind-merge`, as the plan lists. Each later `shadcn add`
  needs the same one-line rewrite, or the package can be taken instead.
- **JetBrains Mono is not bundled yet** (T010 is unticked). Bundled under its own name it
  becomes the terminal's face on this machine at once, before xterm.js has been taught to
  wait for a web font.
- **Tailwind's reset is not loaded.** The first shadcn component drawn in the window needs
  one scoped to the new components; a global one restyles the old interface.
- **The built CSS doubled** (69 KB to 137 KB): 58 KB of it is utilities for 17 stock
  components that nothing draws yet.

## Phase 2: the shell

### Gates (T037), 2026-11-15

| Gate | Result |
|---|---|
| `pnpm exec vitest run --maxWorkers=4` | 5,380 passed, 1 failed (the known `tests/e2e/app-launcher.test.ts`), 384 files |
| `pnpm typecheck` | clean |
| `pnpm exec eslint ui/src tests/e2e --max-warnings 4` | clean |
| `pnpm exec vite build` | succeeds |
| `cargo test -p tervin-app --no-fail-fast` | 870 passed, 0 failed, 49 test binaries. Run because `tauri.conf.json` changed; `--workspace` was not run |
| `pnpm e2e` | not run: it needs the built app, and the app was not built in this phase |
| `ui/src/lib/ipc.registered.test.ts` | green, unedited; no Tauri command added, removed or reshaped |

### Where the old shell's tests went (T029)

- `components/topbar.dom.test.tsx`, `design/glow/topbar.dom.test.tsx` and
  `design/glow/rail.dom.test.tsx` were deleted with the bar and the rail. Their claims
  that still describe something are in `shell/shell.dom.test.tsx`: one navigation, the
  current place marked once with More open or closed, Search naming the bound chord,
  Review's count in its name, and no tab row.
- `shell/bell.dom.test.tsx`: the count and its rows are the waiting slot's
  (`design/tervin/waitingblock.dom.test.tsx`); a Thread both waiting and asking is one
  row (`a_thread_holding_three_requests_is_one_row`); a click goes where the answer is
  given and answers nothing; log errors are the problem row's. The bell's per-row
  deadline sentences (an ACP request waits as long as you take, a hook's own deadline, a
  passed deadline) are not drawn in the slot. They are the Agents inbox's
  (`surfaces/agents/inbox.dom.test.tsx`, `lib/deadline.test.ts`).
- `shell/identity.dom.test.tsx`: the version, the keyboard reference and "no account, no
  login, no paid tier" are `shell.dom.test.tsx`'s "what More holds besides places". The
  project initial and the identity button are gone with the bar; who git would commit as
  is a line at the foot of More.
- `shell/identity.noopener.dom.test.tsx` is `shell/moremenu.noopener.dom.test.tsx`, with
  the same two claims against the More menu.
- `healthdot.dom` and `tokensparkline.dom` moved to `components/` with their components;
  `gitchip.dom`, `agentchip.dom` and `statusbar.dom` moved to `surfaces/terminal/`, the
  one surface that draws them until phase 3.
- `surfaces/overview/` was deleted with the surface (T024).

### Tests whose expectations changed, and why

- `app.density.dom.test.tsx`: the narrowest window is 900, not 1280, and the surface
  area is the window less the sidebar. The table lost Specs, Runs, Overview and Insights
  and Debug became Diagnostics. The shell's four claims are now about the rail: every
  control is drawn at 900, the place is marked once, the sentence is spoken, and widening
  to 1440 gives words back and adds no control. The palette's width claim reads its
  Tailwind class, because the dialog has no inline width any more.
- `design/columns.test.ts`: the waiting sentence fits one line at 256 through nineteen
  agents (the earlier figure of nine was a prediction; nineteen is the measurement). The
  status bar's rigid fields fit beside the file explorer at its 180px floor at 900, and
  beside the explorer as it opens (320px) they are over by 55.64px. That is stated as a
  measured figure, the way the well's eighty-column figures are, and not defended: it
  needs quiet chrome off, the explorer on and the narrowest window together, and T053
  takes every one of those fields out of the band in phase 3.
- `components/palette.ranking.dom.test.tsx`: the category column is 96px, not 92, because
  the palette is drawn in Inter at 12px and "Terminal profiles" is 95.43px there.
- `design/geometry.test.ts`: a dialog in `components/ui/` drawn with `DialogContent` is
  exempt from wearing the old `.overlay-scrim`, and the same test now holds that the
  redrawn overlay reads `bg-scrim`.
- `app.notices.dom.test.tsx`: its visibility helper fakes `document.hidden` as well,
  because `ToastHost` reads `hidden` now. `shell/` is a scanned folder, and the word the
  old comparison used is a class in the old sheets that Tailwind would emit a utility for
  (`no_utility_the_build_emits_is_a_class_the_old_interface_already_uses`).
- `tests/e2e/visual.ts` and `visual.test.ts`: the narrow stored width is 900, and the
  overlay picture is taken over Board, since Specs is a view of it. The committed
  baselines are still the old interface at 1280 and are retaken in phase 8 (T112).
- `tests/e2e/shell-width.e2e.ts`: rewritten for the sidebar at 900, 1000, 1280 and 1600.
  It type-checks and lints; it was not run.

### A finding for the owner

- `crates/tervin-app/capabilities/default.json`'s description and the reason string in
  `crates/tervin-app/tests/capability_surface.rs` still name `ui/src/shell/TopBar.tsx` as
  the caller of `core:window:allow-start-dragging`. The callers are now the sidebar head
  (`ui/src/shell/Sidebar.tsx`) and the terminal's tab band. Both texts are host files this
  phase was not to edit, and no check reads the path, so they were left as they are.

### Not seen (T038)

The window was not opened in this phase, as in phase 1, and `pnpm e2e` was not run. So
none of these was seen: the sidebar against `Main.png` and `Narrow.png` at 1440, 1000, 999
and 900; the waiting slot with zero, one and two waiting; VoiceOver reading the sentence
once; the window dragging by the sidebar head; the chords and the palette in a real
WebKit; the old Board, Agents and Review inside the new shell.

What a person should look at first, in this order:

1. **The sidebar against `Main.png`, in Glow and in Paper.** The surfaces beside it are
   still the old interface on the old page colour, and the sidebar is the first redrawn
   thing on screen. A missing reset shows here first.
2. **Dragging the window** by the sidebar head and by the empty part of the tab band, and
   the traffic lights sitting in the head's 68px inset rather than over the logo.
3. **The window at 999 and 1000 wide**, where the sidebar changes width, and at 900, where
   the terminal well is narrowest.
4. **⌘K with a pane focused** opens the palette, and **⇧⌘K** clears the terminal.
5. **The waiting slot with a real Claude Code Thread held on a permission**: the block,
   its row going to the pane, and the rail's square at 900.
