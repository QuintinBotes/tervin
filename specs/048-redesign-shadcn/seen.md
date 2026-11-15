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
