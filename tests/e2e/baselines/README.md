# Committed pictures

**Twelve, recorded on 2026-11-16 and not yet looked at by the owner.**

Three surfaces, two themes, two widths: the sidebar, the header of the first terminal pane,
and the keyboard reference's card with the 4px margin that holds the ring it is set off by,
each photographed under the dark and the light theme at 900 and 1440 CSS pixels. `dark/` and
`light/` hold six PNGs and six sidecars apiece.

**They replace twelve that spec 048 made into pictures of nothing.** The set recorded on
2026-09-13 was the top bar, the status bar and the same card, under the Graphite and Paper
chromes at 1280 and 1440. Spec 048 removed both bands, deleted the three chromes for a dark
and a light theme, moved the window minimum to 900, and put every overlay on the stock
dialog, which casts a ring rather than `--shadow-overlay`. The old twelve were deleted in
the commit that added these. The history of the sets before them is in this file's git log.

**What these were taken on.** The interface at `57ee73c`, whose `ui/src` this commit leaves alone,
on macOS 27.2.1 at devicePixelRatio 2, in a viewport of 900x900 and 1440x900, under a
throwaway profile whose HOME is resolved (see `wdio.conf.ts`). Those are the conditions in
every sidecar, and a run on a different scale factor or a different macOS major release
refuses to compare rather than reporting a difference that is about the machine. Whether the
screen was locked was not recorded for this run.

**What each one shows, as read when it was written.** Spec 048's task T112 leaves these for
the owner to look at after T116 compares the real window with the design pack; until then
they are what the window drew, not what it should draw.

- `sidebar@1440`: the 256px column. The mark and "Tervin" at the top right of the head, the
  outlined "Nothing is waiting on you" slot with its check, Terminal current on the accent
  with its icon in the primary colour, Board, Agents, Review with a count of 1 (the fixture
  repository's one changed file), then Search with its ⌘K key cap and More at the foot.
- `sidebar@900`: the 64px rail. The mark, the waiting slot as a square with the check
  alone, the four places as icons with Terminal's on the accent, Search and More.
- `pane-header@1440` and `@900`: `~/fixture/widget-service`, the branch glyph and `main`,
  and the split button at the right. No close button: the pane is alone in its tab.
- `key-reference@1440` and `@900`: the card at 700x660, "Keys", the focused filter field
  (its ring and caret are ignored), Close, the line under the title, the "Everywhere" group
  from New pane to Move tab later, and the foot with Open Settings. The 4px margin shows the
  scrim over the Board surface, so the two widths are not the same bytes: the Board behind
  the card's left edge differs between them.

**The terminal was on the WebGL renderer for all twelve, and no renderer was pinned.** Each
sidecar records which one drew it and nothing compares that, for the reason
`BaselineRecord.renderer` gives. What makes the pin unnecessary is that no picture here holds
a terminal's grid: `NEVER_IN_A_BASELINE` refuses a crop that overlaps one, which is why the
keyboard reference's card is photographed over the Board surface. The pane header is inside
the well's box and outside its grid, which is the line that rule draws since spec 048, and a
picture whose text holds this run's temporary profile is refused by its words.

**A stored frame is a claim nobody but a person can check.** The run that took these going
green afterwards proves they are reproducible; it does not prove they are correct. What a
reader should do with a diff against one of them is open it rather than accept it.

## What to store, and the two widths to store it at

- `<theme>/sidebar@<width>.png`: the navigation, head to foot, at the window's height.
- `<theme>/pane-header@<width>.png`: the 34px line the first terminal pane opens with, as
  wide as the pane: 1184x34 CSS pixels at 1440 and 836x34 at 900.
- `<theme>/key-reference@<width>.png`: one overlay card with a 4px margin around it, so the
  one-pixel ring that sets the card off from the page is inside the picture.

**900 and 1440.** Both come from `tauri.conf.json`: `minWidth` and the `width` the window
opens at. Since spec 048 they are two arrangements of the shell again rather than two sizes
of one: below `RAIL_BELOW`, 1000 in `ui/src/App.tsx`, the sidebar is its 64px rail whatever
the person chose, and at 1440 it is the column they chose, 256px by default.

**2560, the third width the design pass names, is not stored, and not because it could not
be.** It was expected to be impossible: a window cannot be wider than the display, and the
machine this was surveyed on has 1728 CSS pixels, and it is not: `set_window_rect` grants
the viewport, the window hangs off the screen, and the frame comes back whole because it is
a `WKWebView` snapshot rather than a capture of the display. Pictures at it were taken under
the v3 shell, looked at, and deleted because nothing branched or stretched; nothing has been
taken at it under spec 048. The width is still asked for on every run and the answer read
back and printed with the display, so the day a machine refuses the size it says so instead
of filing a frame under a width nobody got.

`tests/e2e/visual.ts` holds the reasoning for all of it: which surfaces and why so few, what
may never appear in one (`NEVER_IN_A_BASELINE`), the comparison threshold
(`BASELINE_COLOUR_THRESHOLD`, zero, measured), and the ignore-list (`IGNORED_REGIONS`, one
entry, measured). That entry is the keyboard reference's filter field, which draws a caret
and a focus ring on a window that holds the keyboard and neither on one that does not, and
what it costs is 38,400 of the card's 1,891,776 device pixels: no committed picture here says
anything about that field. `tests/e2e/visual.e2e.ts` is what takes the pictures and
`tests/e2e/visual.test.ts` is what tests the deciding.

## The sidecar, and why a picture alone is not enough

Each PNG has a `.json` beside it recording what was true when it was taken:

```json
{
  "conditions": {
    "theme": "dark",
    "cssWidth": 1440,
    "cssHeight": 900,
    "scaleFactor": 2,
    "macos": "27.2.1"
  },
  "crop": { "x": 0, "y": 0, "width": 512, "height": 1800 },
  "renderer": "webgl"
}
```

`renderer` is the one field written and never compared. It says which renderer was drawing
the terminal when the shutter went, so a difference nobody can explain has one more fact
beside it; a mismatch is reported on the failure and does not decide it, because the
renderer paints inside the grid and no crop here contains one.

A frame does not carry the display it was taken on. This one is a `WKWebView` snapshot at
the backing scale, so a 1440x900 window is 2880x1800 device pixels here and 1440x900 on a
1x display — the same interface, a different picture in every pixel. Text rasterisation
moves with a macOS major release for the same kind of reason.

So a run whose conditions do not match **refuses to compare and says which condition**,
rather than reporting a diff of every pixel. A red run that says "everything changed" is
one people stop reading, and the second time somebody sees one they stop reading the
first as well. macOS is compared at major-version granularity only; see `macosMajor` for
why that is a judgement rather than a measurement.

A refusal fails the run. It is never a skip — a check that is green because it declined to
look is worse than no check, because it is believed. A frame taken at a width that is not
one of the two above is refused the same way, before it can be compared *or* stored: the
width in a picture's name is the one the page reported, so a window that failed to become
the size it was told to would otherwise be filed as a picture of the other arrangement.

## What is pinned before the shutter, and one thing that was wrong until 23.7.6

Every animation on the page is seeked to its end before a frame is taken. WebKit suspends
the document timeline for a webview it treats as not visible, so a transition that starts
on this window never advances and never ends — it is *still*, at the value it began from.
The first twelve-picture pass found what that had already cost: every `.btn` in the two
bands was stored with a **black** border instead of `--tervin-line` (`#DCD6C9` in Paper),
and the overlay card was stored over a scrim that had not faded in, so it did not read as
floating over anything. Both are frozen transitions, both were approved into the six
pictures spec 23.7.4 committed, and both are fixed. See `settleAnimations` in
`tests/e2e/visual.ts`.

A crop is also photographed more than once and only used when two frames a settle apart are
identical: after a resize this window repaints its text a second time, and nothing in the
page says so.

`pnpm e2e:baseline` checks the same conditions again before it promotes anything, this time
between a stored frame and the stored picture it would replace. A refusing run writes no
diff at all, so the case that second check exists for is a set of artefacts that arrived
from somewhere else — a CI failure bundle downloaded and accepted locally is the obvious
one. **A diff measured on a machine whose conditions are not the baseline's is a report
about the machine, not about the app**, and committing one would look entirely plausible in
review.

## When a run goes red

Four files land in `artifacts/e2e/visual/` for the surface that differed:
`<theme>--<surface>@<width>.{diff,actual,baseline}.png` and a `.json`. The failure names
the three pictures. Open the diff first: differing pixels are red over a faded copy of the
committed frame, so it reads as a picture of the surface rather than as a page with holes
in it. The message also carries the differing-pixel count and the box they fell in, which
is usually the diagnosis on its own — a change confined to four small arcs at the corners
is a radius, and one spread across a band is a fill.

The `.json` is not a picture and is not for reading. It records the conditions and the crop
*this run's* frame was taken under, in exactly the shape the sidecars in this directory
have, which is what makes accepting the difference a copy of two files that were written
together.

A surface that changed **size** leaves the two frames and no diff, because there is no
per-pixel comparison of two frames that are not the same size. The failure says both sizes.

## Accepting a difference

```sh
pnpm e2e:baseline                                 # prints every diff; accepts nothing
pnpm e2e:baseline -- light--key-reference@900     # accepts that one, by name
```

The first command lists each pending difference — the diff's path, how many of its pixels
are marked, the box they fall in, and the conditions the frame was taken under — and then
exits non-zero having written nothing. A surface moves only when it is named exactly as
printed. There is no `--all`, several may be named at once, and one bad name accepts
nothing at all. With no difference pending it exits non-zero too: that state means the last
run matched every picture, and regenerating from it would overwrite one nobody had a reason
to touch.

The specification this was built to asked for "a documented way to regenerate
baselines that requires the diff to be looked at, because a one-command blind regeneration
is how a visual suite stops being one". What that command cannot do is make anybody open
the diff. It makes the diff exist, name the surface, and be the thing whose name you have
to type. That is the whole of the claim.

Then commit the PNG **and** its `.json`, and run the lane again. The green comes from that
run, against the picture that is by then committed.

## Capturing one for the first time, or moving one to another machine

```sh
TERVIN_E2E_UPDATE_BASELINES=1 pnpm e2e:spec -- tests/e2e/visual.e2e.ts
```

Neither of those two jobs leaves a diff — a surface with no committed picture has nothing
to compare against, and a machine whose conditions the stored picture refuses is refused
*before* any comparison — so neither is `pnpm e2e:baseline`'s. This run rewrites every
picture it reaches, writes the frame it replaced and the diff against it into
`artifacts/e2e/visual/`, prints every path, reports that it verified nothing, and **fails
on purpose**. The green comes from the ordinary run afterwards.

It is the blunter of the two instruments and should be reached for last: a rewrite of twelve
pictures is eleven nobody was looking at.

## What is not in here

A pane. A terminal draws the developer's own `user@host` prompt and the run's temporary
profile path, which is non-deterministic and is a person's identity in a committed file.
`NEVER_IN_A_BASELINE` enforces that rather than leaving it to care, and it is why the
overlay's picture is taken over the Board surface rather than over a workspace. That surface
was Specs, and Plan before that, and this line went on naming one after the switcher stopped;
`visual.e2e.ts` reads the name and the chord off the action the product dispatches now, for
exactly the reason this sentence had gone stale. The pane header is the one part of a pane
stored here, and it is refused if its text holds the run's temporary profile.

The command palette, for the same reason found the same way: its `Open a different
project` row draws the project's directory as its hint, which under this harness is a
fresh `mkdtemp` on every run. The first capture of it showed `/var/folders/vm/844606fx…`
and that is what took it off the list.
