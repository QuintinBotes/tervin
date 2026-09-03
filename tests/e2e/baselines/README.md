# Committed pictures

**There are none, and this is the commit that emptied the directory.**

There were twelve, three surfaces, under both chromes, at two widths, and every one of
them was a picture of a shell this product no longer has. The v3 frame replaced the footer
dock with a rail of twelve surfaces down the left edge, the status rail along the bottom of
the window with a 28px band under the terminal well, and the top bar's contents with a
mark, a tab row and a palette pill; and the window minimum went from 720 to the design's
1280 by 760, which is a width no stored picture was taken at. A baseline that cannot match
is not a weaker check than one that can. It is a red run nobody can act on, and the honest
answer to a picture whose subject has gone is to delete it rather than to leave it failing.

The pictures were not re-recorded here because the commit that changed the shell could not
take them: the visual harness drives an assembled application through a WebDriver session,
which is a lane this work did not run. So the state of this directory is exactly what is
true: the frame changed, nothing has been photographed since, and the next run will say
there is no baseline to compare against.

## What to store, and the two widths to store it at

- `<chrome>/top-bar@<width>.png`: the 56px band above every surface.
- `<chrome>/status-bar@<width>.png`: the 28px band under the terminal well. It is drawn on
  the Terminal surface only, which is the surface every picture here is taken over.
- `<chrome>/key-reference@<width>.png` — one overlay card with a 60px margin around it, so
  `--shadow-overlay` is inside the picture. A card that stopped lifting off the page matches
  an unpadded crop of itself exactly, which is why the margin is there.

**1280 and 1440.** Both come from `tauri.conf.json`: `minWidth` and the `width` the window
opens at. They were 720 and 1440, one on each side of `NARROW`: the 860 in `ui/src/App.tsx`
below which every two-column surface dropped its supporting column, and they were two
*arrangements* of the shell rather than two sizes of one, which was the whole argument for
the second six pictures. That threshold is unreachable under a 1280 minimum and the branch
it chose was deleted with it, so the second width is now simply the narrowest window a
person can make: what it shows is the same arrangement with less room in it, and the one
thing in the bar that gives way, the palette pill, giving way as far as it is allowed to.

**2560, the third width the design pass names, is not stored, and not because it could not
be.** It was expected to be impossible: a window cannot be wider than the display, and the
machine this was surveyed on has 1728 CSS pixels, and it is not: `set_window_rect` grants
the viewport, the window hangs off the screen, and the frame comes back whole because it is
a `WKWebView` snapshot rather than a capture of the display. Six pictures were taken at it,
looked at, and deleted: both bands were the 1440 arrangement with a wider gap in the middle,
nothing branched, nothing stretched, and the one overlay card is `min(720px, 96vw)` and
therefore the same 720 pixels it is at 1440. The width is still asked for on every run and
the answer read back and printed with the display, so the day a machine refuses the size it
says so instead of filing a frame under a width nobody got.

`tests/e2e/visual.ts` holds the reasoning for all of it: which surfaces and why so few, what
may never appear in one (`NEVER_IN_A_BASELINE`), the comparison threshold
(`BASELINE_COLOUR_THRESHOLD`, zero, measured), and the ignore-list (`IGNORED_REGIONS`, empty,
also measured). `tests/e2e/visual.e2e.ts` is what takes the pictures and
`tests/e2e/visual.test.ts` is what tests the deciding.

## The sidecar, and why a picture alone is not enough

Each PNG has a `.json` beside it recording what was true when it was taken:

```json
{
  "conditions": {
    "chrome": "graphite",
    "cssWidth": 1440,
    "cssHeight": 900,
    "scaleFactor": 2,
    "macos": "26.6.1"
  },
  "crop": { "x": 0, "y": 0, "width": 2880, "height": 88 }
}
```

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
`<chrome>--<surface>@<width>.{diff,actual,baseline}.png` and a `.json`. The failure names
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
pnpm e2e:baseline -- paper--key-reference@1280    # accepts that one, by name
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
overlay's picture is taken over the Plan surface rather than over a workspace.

The command palette, for the same reason found the same way: its `Open a different
project` row draws the project's directory as its hint, which under this harness is a
fresh `mkdtemp` on every run. The first capture of it showed `/var/folders/vm/844606fx…`
and that is what took it off the list.
