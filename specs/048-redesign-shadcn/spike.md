# Spike (T004): does the stack build here

Run on 2026-11-15, on branch `redesign-shadcn`, Node 22.23.5, pnpm 10.32.1.

**Result: it builds. No fallback that stops the work was reached.** Fallback 3 was taken
(the palette will not be shadcn Command), and three things in the plan had to change to
keep the old interface as it was. Each is below.

The spike was run in this worktree and not in a throwaway one, because the task was
confined to it. What it installed is what T005 keeps, less two packages removed again.

## Versions

Every version was chosen as the newest one published on or before 2026-11-01, two weeks
before the run. Dates are from `npm view <pkg> time --json`. Installs were made with
`pnpm --config.minimumReleaseAge=20160`, and the 45 package versions the lockfile gained,
transitive ones included, were then checked one by one against the registry: the youngest
are 15 days old.

| Package | Version | Published | Newer one skipped |
|---|---|---|---|
| `tailwindcss`, `@tailwindcss/vite` (dev) | 4.3.3 | 2026-07-16 | 4.3.4 (2026-11-02), 4.3.5 |
| `@base-ui/react` | 1.9.0 | 2026-10-09 | none |
| `class-variance-authority` | 0.7.1 | 2024-11-26 | none |
| `clsx` | 2.1.1 | 2024-04-23 | none |
| `tailwind-merge` | 3.7.0 | 2026-09-12 | none |
| `lucide-react` | 1.66.0 | 2026-10-31 | 1.67.0 to 1.73.0 |
| `react-resizable-panels` | 4.16.0 | 2026-10-31 | 4.17.0 to 4.23.0 |
| `tw-animate-css` (dev) | 1.4.0 | 2025-09-24 | none |
| `@fontsource/inter` | 5.3.0 | 2026-07-19 | none |
| `shadcn` (the CLI, run with `pnpm dlx`, not a dependency) | 4.23.0 | 2026-10-27 | none |

The Base UI package is `@base-ui/react`. `@base-ui-components/react` has no versions on
the registry.

Installed during the spike and removed again, so neither is in `package.json`:

- `cn` 0.5.1 (2026-10-30). The registry's Base UI components import `cn` from an npm
  package of that name, maintained by shadcn, and the CLI installed it. The plan names
  `clsx` and `tailwind-merge` behind `ui/src/lib/utils.ts`, so the vendored files were
  pointed at `@/lib/utils` and the package removed. **A later `shadcn add` will write
  `from "cn"` again and install it; the import has to be rewritten each time**, or the
  owner can decide to take the package instead.
- `@fontsource/jetbrains-mono` 5.3.0 (2026-07-19). See "Fonts".

## What the CLI did

`components.json` was written by hand at the repository root (style `base-nova`, CSS at
`ui/src/design/tailwind.css`, aliases `@/components`, `@/components/ui`, `@/lib`,
`@/lib/utils`, `@/hooks`), so `shadcn init` was not run: `init` installs unpinned
packages and rewrites the stylesheet. `pnpm dlx shadcn@4.23.0 add` then reached its
registry, resolved `@/` through `tsconfig.json`'s `paths`, and wrote into `ui/src`. The
`root: "ui"` worry in the plan did not arise: with the alias pointing at `ui/src` the CLI
needs no root.

It wrote 19 component files and one hook, and installed `cn`:

`badge`, `button`, `card`, `dialog`, `dropdown-menu`, `input`, `kbd`, `resizable`,
`scroll-area`, `select`, `separator`, `sheet`, `sidebar`, `skeleton`, `switch`, `tabs`,
`toggle`, `toggle-group`, `tooltip`, and `ui/src/hooks/use-mobile.ts`.

`init` would also have added `shadcn` as a dev dependency for one import,
`shadcn/tailwind.css`. That file is 637 lines; the components use nine custom variants
from it (`data-open`, `data-closed`, `data-checked`, `data-unchecked`, `data-selected`,
`data-disabled`, `data-active`, `data-horizontal`, `data-vertical`). Those nine are copied
into `ui/src/design/tailwind.css` and the package is not a dependency.

## What each component imports

| Component | Imports |
|---|---|
| `button`, `badge`, `toggle` | `@base-ui/react` (`button`, `toggle`, `merge-props`, `use-render`), `class-variance-authority` |
| `dialog` | `@base-ui/react/dialog`, `button`, `lucide-react` |
| `dropdown-menu` | `@base-ui/react/menu`, `lucide-react` |
| `select` | `@base-ui/react/select`, `lucide-react` |
| `tabs`, `switch`, `tooltip`, `scroll-area`, `separator`, `input`, `toggle-group` | the Base UI primitive of the same name |
| `card`, `kbd` | nothing but `cn` |
| `resizable` | `react-resizable-panels` |
| `sidebar` | `button`, `input`, `separator`, `tooltip`, and as shipped `sheet`, `skeleton`, `use-mobile` |
| `command` (not added) | `cmdk`, `dialog`, `input-group` |

**Command brings Radix.** `cmdk` 1.1.1 depends on `@radix-ui/react-dialog`,
`@radix-ui/react-id`, `@radix-ui/react-primitive` and `@radix-ui/react-compose-refs`. That
is fallback 3: `command.tsx` and `cmdk` were not added, and phase 2 keeps
`CommandPalette.tsx`'s own list inside the Base UI Dialog. The palette will not be shadcn
Command, which the brief asks for by name; the owner should know before T031.

**Sidebar as shipped** brings a Sheet for widths under 768px (through `use-mobile.ts`),
writes a `sidebar_state` cookie on every toggle, and listens on `window` for ⌘B and ⌃B.
All three are deleted from the vendored file, with `SidebarMenuSkeleton`, whose pulse is a
loop on something that is not running. `sheet.tsx`, `skeleton.tsx` and `use-mobile.ts`
were deleted with them. `ui/src/components/ui/ui.dom.test.tsx` holds the listener and the
cookie as gone.

Two more edits to stock files, both to keep a rule of the brief:
`dialog.tsx`'s overlay lost `supports-backdrop-filter:backdrop-blur-xs` (no glass) and
reads `bg-scrim` in place of `bg-black/10` (no colour outside the theme);
`scroll-area.tsx` lost an unused `React` import that `noUnusedLocals` refuses.

## Layers: what survived and what did not

`@import "./base.css" layer(legacy)` survives the build. The proof is a comparison, not a
reading: the contents of `@layer legacy` in the new build are byte for byte the CSS the
old build emitted (68,118 bytes, font faces left out of both), in the same order.

Four things in the plan did not hold:

1. **The old sheets cannot be imported from the Tailwind file.** Tailwind rewrites what
   passes through it: every `color-mix()` gained an `@supports` fallback, in about 40
   places. So `ui/src/design/legacy.css` is a plain file that Vite inlines itself, and
   `main.tsx` and `quick.tsx` import three sheets in order (`fonts.css`, `tailwind.css`,
   `legacy.css`) where T006 says one.
2. **Tailwind's preflight is not imported.** It resets margins and padding on every
   element, list styles, heading sizes, `code` and `pre` faces, and sets
   `svg, img, canvas { display: block }`. `base.css` has no universal reset and the old
   interface relies on the user agent's defaults for all of those (16 headings, 7 list
   items, 35 `code`, 11 `pre`, every inline icon). A layer below `legacy` does not help,
   because `legacy` only wins where it sets the same property. The `base` layer is
   declared and empty. **The first phase that mounts a shadcn component needs a reset
   scoped to the new components**; shadcn's classes assume one (`border` draws nothing
   without `border-style: solid`).
3. **One old rule loses inside a layer.** `base.css` wins `.cm-editor.cm-focused` against
   CodeMirror's injected sheet on document order. CodeMirror's sheet is unlayered, and an
   unlayered rule beats a layered one whatever the order. The rule is restated, unlayered,
   at the foot of `legacy.css`. It is the only rule the old sheets write against a
   library that injects CSS; `xterm.css` is a file and went into the layer with them, in
   the position it had.

4. **Tailwind must not read the old sources.** Pointed at `ui/src`, it emitted a utility
   for every word in any file that is one, 602 classes. Five of them are class names the
   old system already uses: `.grow` and `.truncate` in `base.css`, and `.visible`,
   `.invisible` and `.shadow`, which xterm.js puts on its own scrollbar. A utility
   outranks `legacy`, so the terminal's scrollbar was being given a box shadow and
   `visibility: hidden` by classes nobody wrote for it. Tailwind now reads the redrawn
   folders only (`source(none)` and one `@source` per folder), which leaves 570 classes
   and no name in common. `tailwind-usage.test.ts` builds the app and fails if an emitted
   utility is ever a class the old sheets or xterm's use, or if a keyframe name is
   declared twice; it was run against a component written to break it and failed.
   **Every later phase adds its folder to `tailwind.css` and `redrawn.ts` together, and
   cannot use `truncate`, `grow`, `shadow`, `visible` or `invisible` as bare classes
   until the old class of that name is gone.**

History's stylesheet used to load with its lazy chunk and now loads with the rest. Its
position in the cascade is the same: last.

## Custom properties defined by both systems

One: **`--font-mono`**. Tailwind's theme defines it in the `theme` layer, `base.css`
defines it in `legacy`, which is later, and `App.tsx` writes it inline. So the old value
wins and `font-mono` reads the terminal font. The plan's default
(`--font-mono: var(--tervin-font-mono)`) would be a cycle, because
`--tervin-font-mono` is `var(--font-mono)`; nothing was written, and `theme.css` says
phase 8 must define it when `base.css` goes.

No name in the design pack's theme, in Tailwind's default theme, or in shadcn's mapping
(`--color-*`, `--radius-*`, `--font-sans`) is defined by `base.css`, `glow.css`, the
surface sheets, `xterm.css`, or written by `applyChrome`.

## Existing tests that went red, and why

Six, beside the one known failure (`tests/e2e/app-launcher.test.ts`).
`fonts.test.ts`'s build test, which the plan expected to fail, passed.

| Test | Why | What was done |
|---|---|---|
| `chrome.test.ts`, `geometry.test.ts` | Each pins the list of stylesheets by name | `legacy.css` added to both lists; `tailwind.css` and `theme.css` are filtered out by name (`ui/src/design/redrawn.ts`) and held by `theme.test.ts` and `tailwind-usage.test.ts` |
| `motion.test.ts` | Its reduced-motion census found `theme.css`'s rule | Same filter; five new tests read the redrawn folders' class strings |
| `tokens.test.ts` | `var(--foreground)` and others had no definition; then `--color-*` counted as unread | `theme.css`'s definitions resolve a read and are kept out of the unread report, which is about `base.css` |
| `accessibility.dom.test.tsx` | Its outline scan matched a button variant named `outline` | The redrawn folders are skipped, with the reason |
| `empty.dom.test.tsx` | Its table must equal the components on disk | The 17 stock files are listed with one reason |
| `exports.reachable.test.ts` | It resolved relative imports only, so `cn` had no reader | It resolves `@/` |

## Built size

Measured with `pnpm exec vite build`, before any change and at the end of phase 1.

| | Before | After |
|---|---|---|
| CSS | 68,906 bytes in 3 files | 136,581 bytes in 1 file |
| JavaScript | 2,485,698 bytes | 2,486,131 bytes |
| woff2 | 148,756 bytes (5 files) | 245,500 bytes (9 files) |
| `ui-dist` | 2,776 KB | 2,936 KB |

The CSS doubled. 58,171 bytes of it are utilities for the 17 stock components, which no
surface draws yet, so in this phase they are bytes the window parses and does not use.
The old CSS is the same 68 KB. JavaScript is unchanged because nothing imports the new
components outside their tests.

## Not observed

The window. Nothing here was looked at in the running app; `seen.md` says what a person
should look at first.
