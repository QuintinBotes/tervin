/**
 * The frame the window draws around whatever surface is up.
 *
 * A CSS grid and nothing else: a 56px bar across the top, then a row holding the rail and
 * the surface beside it. That is the design's own arrangement, and it replaces four things
 * at once: the footer dock, the status rail along the bottom of the window, the rounded
 * frame around the panes, and the notice rail between the two.
 *
 * **A grid rather than the column of bands it was.** The old shell was a flex column, which
 * is the right shape for four full-width bands stacked on top of each other and the wrong
 * one the moment something stands beside the surface for the whole height of the window.
 * The rail is that, so the second row is its own two-column grid.
 *
 * **The rail's column is `auto`.** 64 and 220 are declared once, by `.glow-rail` and
 * `.glow-rail.is-expanded`, and this column is whatever the rail came out as. Writing the
 * two numbers here as well would be the copy that agrees with the product until somebody
 * moves the other one.
 *
 * **What is inside the surface area is `children`.** The shell knows where things go and
 * not what they say, which is what lets it be mounted in a test with a sentence in it and
 * none of the twelve surfaces, no terminal and no IPC behind it.
 *
 * **Two things are drawn out of flow and neither is a row of this grid.** The toast host is
 * `position: fixed` at the foot of the window, and the overlays are the app's own, drawn
 * after this element. Both are absolutely positioned, so they take no track: a grid whose
 * second row is `1fr` gives the surface everything the bar does not take, and a third band
 * appearing under it would be the notice rail's own defect back again.
 */

import type { ReactNode } from "react";
import { SurfaceRail } from "./SurfaceRail";
import { ToastHost } from "./ToastHost";
import { TopBar } from "./TopBar";
import { KeyHintBar } from "../App";
import type { Keymap } from "../lib/keymap";
import { useWorkspace } from "../lib/store";

export interface ShellProps {
  keymap: Keymap;
  /** How many agents are waiting on an answer, for the bar's chip and its live region. */
  waitingCount: number;
  /** Whatever surface is up, and the context inspector beside it. */
  children: ReactNode;
}

export function Shell({ keymap, waitingCount, children }: ShellProps) {
  const keyHints = useWorkspace((s) => s.appearance.keyHints);

  return (
    <div
      data-testid="shell"
      style={{
        display: "grid",
        // The band is `--topbar-h`, which is `--h-56` and which no surface may change: a
        // bar that changed height between surfaces would reflow the terminal underneath
        // every time you switched.
        gridTemplateRows: "var(--topbar-h) 1fr",
        // One column, and `minmax(0, 1fr)` rather than the implicit `auto` it was. An
        // implicit track is `auto`, which cannot go below its items' min-content, and the
        // bar's min-content was 1620: the shell was 1620 wide in a 1440 window and in a
        // 1280 one alike, measured through the e2e harness. `1fr` alone is not enough
        // either, since `1fr` is `minmax(auto, 1fr)` and inherits the same floor. What that
        // cost was not an overflow anybody could see, because `#root` is `overflow: hidden`:
        // it was a programmatic scroll of 153px the moment focus moved to the right-hand
        // pane of a split, which took the wordmark and the rail off the left of the window.
        gridTemplateColumns: "minmax(0, 1fr)",
        height: "100%",
        // `min-height: 0` on the grid itself as well as on the row below it. A grid item
        // defaults to `min-height: auto`, which refuses to shrink below its content, so
        // four hundred lines of output in a pane would push the whole second row past the
        // bottom of a window that cannot scroll to reach it.
        minHeight: 0,
        background: "var(--tervin-bg)",
      }}
    >
      <TopBar keymap={keymap} waitingCount={waitingCount} />

      <div
        data-testid="shell-body"
        style={{
          // The rail's `auto`, then the surface's `minmax(0, 1fr)` for the reason the row
          // above carries: `1fr` is `minmax(auto, 1fr)`, so a surface whose content is wider
          // than the window would widen this column and the shell with it. A surface that
          // overflows overflows inside its own box; it never widens the shell.
          display: "grid",
          gridTemplateColumns: "auto minmax(0, 1fr)",
          minHeight: 0,
          minWidth: 0,
        }}
      >
        <SurfaceRail />

        <div className="col" style={{ minWidth: 0, minHeight: 0 }}>
          {/*
            The only region that grows, and the only one that may.

            The padding and the gap are one number (`--surface-pad`) because the gutter
            between the canvas and the inspector should read like the gutter between the
            canvas and the window. The gap draws exactly when the inspector is open, which
            is the only time this row has two flex items in it: one surface is on screen at
            a time, and the others are `display: none` or unmounted.
          */}
          <main
            className="grow"
            data-testid="surface-area"
            // The one landmark that holds whatever surface is on screen. Named for the
            // switcher's own word so the rotor's landmark list and the rail's nav agree:
            // "Surface" is the noun the rail's labels are, and a `main` announced as "main"
            // alone would be the least useful entry in the list.
            aria-label="Surface"
            style={{
              display: "flex",
              minHeight: 0,
              minWidth: 0,
              padding: "var(--surface-pad)",
              gap: "var(--surface-pad)",
            }}
          >
            {children}
          </main>

          {/* Under the surface and inside its column rather than across the window, which
              is where the rail's arrival moved it: the bar teaches keys that act on what is
              in front of you, and the rail is beside that rather than above it. A row
              inside the chrome rather than anything floating, which is `docs/DESIGN.md`'s
              "nothing is fixed-position over terminal output". */}
          {keyHints && <KeyHintBar keymap={keymap} />}
        </div>
      </div>

      {/* Mounted once, empty until there is something to say, and out of flow: see the
          host. */}
      <ToastHost />
    </div>
  );
}
