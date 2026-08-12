# Repair the token baseline

> **Runs 2nd of 23.** The `22` in this file's name is an identifier, not a position: it
> was the twenty-second spec written, and slice ids key off it, so it stays. Execution
> order lives in `ORDER.json` and `ROADMAP.md` and nowhere else. Extracted out of the
> Paper Chrome spec's slice 3 and moved to the front, for the reason given below.

## Context

Extracting the Paper Chrome reference build turned up four defects in what ships today.
Two of them are not design questions — they are bugs, and every UI slice between here and
spec 19 would be built and visually judged against them.

**Seven CSS custom properties are referenced in production and defined nowhere.**

| Undefined | Call sites |
|---|---|
| `--radius-lg` | `App.tsx:468`, `SavedCommands.tsx:282`, `CommandPalette.tsx:266`, `ApprovalSheet.tsx:80`, `SettingsPanel.tsx:62`, `CommandHistory.tsx:103`, `DirectoryJump.tsx:138` |
| `--radius-md` | `SavedCommands.tsx:357`, `SettingsPanel.tsx:125` |
| `--radius-sm` | `ApprovalSheet.tsx:159`, `GitPanel.tsx:51`, `SettingsPanel.tsx:195,500,828` |
| `--text-title` | `CommandPalette.tsx:296`, `ApprovalSheet.tsx:94`, `SettingsPanel.tsx:906` |
| `--text-heading` | `SettingsPanel.tsx:860` |
| `--tervin-font-mono` | `TerminalPane.tsx:688` |

`base.css:54-57` defines `--radius-chip/control/panel/system`; `base.css:30-39` defines
`--text-page` through `--text-tag`. None of the seven is among them. An undefined custom
property resolves to nothing, so **every overlay in the app currently renders with radius
0**, every dialog title at inherited size, and the sticky command header in generic
`monospace`.

**No font has ever loaded.** `docs/DESIGN.md:206-210` states the app "bundles them locally
instead" and points at `ui/src/design/fonts.css`. That file does not exist, and
`@font-face` appears nowhere in the repository outside `docs/reference`. `base.css:68`
declares `--font-ui: "Geist", …` and Geist has never been present, so every frame the app
has ever drawn used a system fallback.

## Resolutions

The survey of this spec raised sixteen objections against it. Eight were factual
corrections it applied itself; the six below needed a decision and are settled here so
no slice has to guess. Two more corrections to the table above: the seventh undefined
token is **`--tervin-hover`** (`SavedCommands.tsx:183`, `CommandHistory.tsx:159`,
`DirectoryJump.tsx:181`) — `applyTheme` writes `--tervin-block-hover` and never this —
and it is the most visible of the set, because the selected row in three keyboard-driven
overlays loses its fill and reads as its 2px teal border alone. It is a **colour**, so it
belongs in `themes.ts`, not `base.css`; this slice touches two files.

**The mono font is the user's, and must not be taken.** `App.tsx:91` overwrites
`--font-mono` from `s.appearance.fontFamily` at mount, whose default (`store.ts:180-183`)
is a Nerd Font chain chosen so powerlevel10k and starship glyphs render. Bundling Plex
Mono into `--font-mono` would therefore either do nothing or silently override a user
setting and break that reasoning. Plex Mono is bundled for **chrome** — meta, numerals,
section labels — under its own token. `--font-mono` stays the terminal's, and
`--tervin-font-mono` stays an alias of it, because its one reader is the sticky command
header painted over the terminal and it has to match the output directly beneath it.

**Do not vendor binaries.** `assets/` is four SVGs today and this spec should not set the
precedent of committing binary font files, nor the lockfile churn of adding and then
dropping a dependency. Take `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono`
as real dependencies and import the woff2 through Vite so it bundles into `ui-dist`. The
no-network claim is then proved mechanically: grep `ui-dist` for `https://` or
`fonts.googleapis.com` and get nothing.

**Two overlay radii will exist after this slice, deliberately.** Seven overlays take
inline `--radius-lg`, which 22.1 sets to 10; nine `.overlay-surface` users — `App.tsx:764,839`,
`PathComplete.tsx:66,74,86`, `SearchOverlay.tsx:96`, `TerminalPane.tsx:802,866,952`, counted
rather than the ten this paragraph first claimed — take `--radius-panel`, which stays 8.
This spec repairs names and does not touch call sites, so the divergence is created here on
purpose. Record it in a comment naming spec 20 as where the two vocabularies merge, so it
is inherited rather than rediscovered. Neither token may be aliased to the other in the
meantime: an alias resolves cleanly, passes 22.2, and settles the vocabulary question
silently in the direction of whichever one it points at.

**The 16px title rung is new, and this spec does not add it to the table.**
`docs/DESIGN.md:53-63` runs 27 / 18 / 14 / 13 / 12.5 / 12 / 11.5 / 11 / 10.5 — there is no
16 between 18 and 14. Setting `--text-title` to the Paper Chrome surface-title role
therefore introduces a rung the published scale does not carry. 22.1 defines the token and
records the gap in a comment; spec 20 adds the rung to the table when it owns the type
scale, on the same reasoning as the radius above. Two consequences to inherit rather than
rediscover. Weight and tracking do not become tokens — a custom property holds one value,
weight is already decided at each call site, and the role's -0.01em tracking is applied
nowhere, so it lands with spec 20. And the three readers are not all surface titles:
`CommandPalette.tsx:296` (the search line) and `ApprovalSheet.tsx:94` (the sheet header)
are, but `SettingsPanel.tsx:926` is a form field label, which will render one rung larger
than the About heading beneath it until spec 20 re-points it.

**The token test decides about dynamic names explicitly.** `ApprovalSheet.tsx:79` builds
`var(--tervin-${tone === "muted" ? "line" : tone})`. A naive regex reports a bogus
`--tervin-` token; a regex tightened to ignore it creates a blind spot. Enumerate the
expansions in an allowlist with a comment saying why each is safe. All three resolve
today, so this is about the test not lying, not about a live bug.

**Check drift in both directions, but only fail one.** `--radius-system`, `--h-24`,
`--sp-8`, `--motion-base`, `--motion-slow`, `--text-page` and `--text-section` are
defined and referenced nowhere. A referenced-but-undefined token is a bug and fails the
test. An unused token is a *report*, because several of these are for surfaces specs 20
and 21 build — `--radius-system` is the macOS notification's, which is deliberately
foreign to Tervin's scale. List them with a line each on why they survive.

**IBM Plex Mono does not cover every glyph the interface renders, and the gap must be
measured rather than assumed.** A width probe against the loaded face found that forcing
Plex Mono changes nothing for `U+25BE` ▾ and `U+25B8` ▸ — `plexOnly` and `absent` are
identical to the last decimal at 9, 10.5 and 11px (5.421875 / 6.328125 / 6.625), while a
control on `M` differs (8.53 against 6.33). Identical widths mean the glyph is absent and
both cases fall through to the same fallback. In the app those characters measure narrower
still, ~0.48em against the fallback's ~0.602em, so they are not landing in a mono face at
all.

Three ▾ ship today; ▸ is specified for onboarding. The set that matters is larger: `⌘`
(23 uses), `⇧` (8), `⏎` (7), `→ ↑ ↓` (14), `·` (39). Those are keyboard hints and
separators, which the design puts in mono and right-aligns — so a fallback there breaks
column alignment across the interface, not one caret.

It also violates a rule the design states outright: *"the layout must survive all four
[mono faces] at identical sizes, so never rely on a specific advance width."* A glyph
absent from one face and present in another has a different advance in each, which is that
dependency exactly.

So 22.4 owes a **coverage test, not a spot check**: enumerate every non-ASCII character
the UI renders, measure each against the bundled mono face, and fail on any that resolves
to the fallback *unless* it is on an explicit allowlist with a reason. For each one that
cannot be covered, the choice is stated rather than defaulted — substitute a glyph the
face has, render it deliberately in the UI face, or accept the fallback and stop relying
on its width.

**The visual claim cannot be tested here, and must not be implied.** jsdom does not
resolve `var()` in `getComputedStyle`, and `surfaces.dom.test.tsx` deliberately asserts
nothing about appearance. The static test in 22.2 is the mechanical proof that the names
resolve; the corners themselves are a screenshot. Do not let a green suite be read as
proof of the visual claim — write down which half was verified by which.

## Why this runs second rather than at spec 20

Thirteen specs of interface work sit between hardening and the Paper Chrome pass. Each
will be looked at, judged, and adjusted. Doing that against a baseline where overlays are
square by accident and the declared typeface is absent means every one of those judgements
is made against the wrong picture — and when the tokens are finally repaired, all of it
needs re-judging.

It is also, separately, the cheapest possible way to make the app look considerably
better: the corners were designed, they simply never resolved.

The Paper Chrome values are used as the targets, so this is not throwaway work — it is the
first slice of spec 20, brought forward.

## Slices

### 22.1 — Define the seven, at their Paper Chrome values
Radius: overlays 10, panels and the well 8, inner cards 6, controls 5. Type:
`--text-title` to the surface-title role, 16px/600/-0.01em; `--text-heading` to the same
scale one step down. `--tervin-font-mono` to the mono stack the appearance setting already
resolves.

Do not rename the call sites yet — spec 20 owns the vocabulary change. This slice makes
the existing names resolve.

*Exit:* every overlay has visible corners. A screenshot before and after goes in the PR.

### 22.2 — A test that fails on the next undefined token
The reason seven accumulated is that nothing checks. Walk every `var(--…)` reference in
`ui/src` and assert the name is defined in `base.css` or written by `applyTheme`.

This is the same shape as the readership-matrix fixture the project already uses — a check
that makes drift a failing test rather than a discovery. It fails today, passes after 22.1,
and keeps passing.

*Exit:* the test exists, and deleting a definition turns it red.

### 22.3 — Ship the fonts, honestly
Bundle IBM Plex Sans and IBM Plex Mono as local `woff2` subsets with a real
`ui/src/design/fonts.css`, under the existing `font-src 'self'` CSP — the reason
`DESIGN.md` gives for bundling is sound even though the bundling never happened: a desktop
tool must not need a network round-trip to render its first frame.

Going straight to Plex rather than adding Geist first: spec 20 replaces the interface face
anyway, and installing a typeface twice to honour a document that was already wrong is
work for nobody.

**Budget for the shift.** The app has never rendered in its declared face, so this moves
measurements everywhere. That is not a regression to fix — it is the layout being seen for
the first time. Re-check dense rows and the status rail after.

*Exit:* the first frame renders in Plex with the network unavailable, verified rather than
asserted. A fallback chain is declared and honest.

*Status:* the build-side half is done and tested — `fonts.test.ts` drives a real Vite
production build and asserts the emitted stylesheet fetches four local `woff2` and nothing
else. The visual half is **not verified**. Nobody has launched the app with the network
off. The steps are written down at `docs/MANUAL-TEST.md` section 10b and marked as not yet
run; until someone runs them this slice is incomplete, which is a different thing from
failed.

### 22.4 — Correct the claim in DESIGN.md
`docs/DESIGN.md:205-210` currently describes bundling that does not exist. Fix the sentence
in the same change that makes it true.

Do not carry it forward with the typeface names swapped — that would reproduce the original
error with new nouns, and the whole point of this project's documentation standard is that
a claim is made after the thing works, not before.

*Exit:* the paragraph describes what the repository contains, and the coverage test the
Resolutions section asks for exists — every non-ASCII character in `ui/src` measured against
the bundled faces, with a written reason beside each one that falls through.

*Status:* done, and the coverage test earned itself immediately. The first attempt at this
slice moved `kbd` onto `--font-meta` and wrote into DESIGN.md that key caps render in IBM
Plex Mono. The bundled subset has none of ⌘ ⇧ ⌥ ⌃ ↵ ⇥ ⌫ ⌦ ← →, so every cap in the product
drew its letter in Plex and its modifiers in a system face. `ui/src/design/glyphs.test.ts`
decodes the shipped `woff2` and fails on exactly that; key caps now take `--font-keycap`,
which names no bundled family on purpose.

### 22.5 — Raise the type floor to 10.5px
`docs/DESIGN.md` sets a 10.5px floor at line 65 and specifies a 10px event tag at line
103. `base.css:39` ships `--text-tag: 10px`. The design system lost an argument with
itself and the implementation quietly took the losing side.

**The survey corrected two things here.** `PaneTree.tsx:158` is not a `--text-tag` call
site — it is a hard-coded `fontSize: 10` on a `.label` span, so raising the token would
leave the exit criterion unmet while looking done. And the token's call sites are not the
whole problem: a scan of every numeric font size in `ui/src` also finds
`FileExplorer.tsx:177` at **9px** and `SettingsPanel.tsx:151` at 10px, neither of which
this spec originally named. (`SettingsPanel.tsx:141` at 11px is fine — the scale defines
`--text-label: 11px`.)

So the instruction is a scan, not a list: raise `--text-tag` to 10.5, fix every hard-coded
size below the floor, and remove the contradiction from `DESIGN.md` line 103.

*Exit:* an assertion over every numeric font size in `ui/src` fails on the pre-slice tree
naming `FileExplorer.tsx:177`, `PaneTree.tsx:158` and `SettingsPanel.tsx:151`, and passes
after. No text in the interface renders below 10.5px.

## Explicitly not in this spec

The well inversion — `themes.ts:63-64` makes `terminalBg` equal to `panel`, a step
*lighter* than the app background, so today's well is the lightest surface rather than the
darkest, exactly inverting Paper Chrome's central idea. That is a theme-model change and it
belongs with the `ChromeTheme` / `TerminalPalette` split in spec 20.4, not here.

## Verification

```sh
pnpm exec vitest run && pnpm exec tsc --noEmit
cargo test --workspace
```

Manual: open the palette, the approval sheet, Settings and the directory jump. All four
have corners. Disconnect the network, relaunch, and confirm the first frame is Plex.
