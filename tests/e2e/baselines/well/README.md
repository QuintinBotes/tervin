# The well's pictures, which are evidence and not baselines

Nothing compares these. They are not in `BASELINED_SURFACES`, `expectSurfaceMatchesBaseline`
never asks for them, and no run goes red because one of them changed. They are here because
`docs/PERFORMANCE.md`'s section "The glass well, form A" makes a claim about what reached the
screen, and a sentence about a colour is worth less than the frame it was read off.

The directory above holds pictures of a different kind. Those are compared, pixel for pixel,
against a frame the harness takes again on every run, and `tests/e2e/visual.ts` holds the whole
of that reasoning. **These are not those**, which is why they are in a directory of their own
rather than beside them.

## What is in here

`tests/e2e/well.e2e.ts` writes them, one pair, from measurement (3):

- `tint-as-a-cell-colour.png`, form A as built. A Block's fill is a bottom-layer
  `backgroundColor` decoration, which xterm resolves per cell inside the renderer, under the
  glyphs.
- `tint-behind-a-transparent-canvas.png`, the same screen with `allowTransparency` turned on,
  the theme's background carrying an alpha byte, and the card's decoration elements pushed
  behind the canvas at `z-index: -1`. That is the arrangement the design would need for a fill
  that is a gradient rather than a flat colour, and the picture is the answer to whether it
  works.

Each has a `.json` beside it carrying the method line, the viewport and the scale factor it was
taken at. A picture with no sidecar is a picture of a window nobody can reproduce.

## What is in the frames, and what is deliberately not

The crop is one pane's `.xterm-screen` and nothing else, so no top bar, no rail, no status band
and no path out of the machine that took them. The shell in the pane runs with a prompt the
spec sets itself, `PROMPT='tervin %# '`, rather than the one a throwaway profile's zsh would
draw, because that one is the machine's hostname. The commands in the frames are the spec's
own.

## Retaking them

`TERVIN_E2E_NO_PICTURES=1 node scripts/e2e-spec.mjs tests/e2e/well.e2e.ts`, after
`pnpm e2e:build`. The scenario overwrites both files and both sidecars.

Two things about the run they came from are in the sidecar and are worth knowing before
comparing a new pair against these by eye: the window was **hidden** to WebKit, because the
machine's screen was locked, so the frames were pumped by the harness rather than painted on a
schedule; and the pane was 72 columns by 16 rows. A frame taken on a window somebody is looking
at is a different picture of the same product, not a contradiction of this one.
