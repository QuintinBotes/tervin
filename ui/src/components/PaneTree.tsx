/**
 * Rendering the pane tree.
 *
 * The tree in `lib/panes` is a value; this turns it into nested flex containers
 * with a draggable divider between every pair of siblings. Recursion mirrors the
 * data exactly, so a layout of any shape renders without special cases.
 *
 * Two details that are easy to get wrong and expensive to debug:
 *
 *  - **Sizes are `flexBasis` percentages with `flexGrow: 0`.** Using `flexGrow`
 *    for the ratio makes a pane's size depend on its content, so a long line of
 *    output would widen its own pane.
 *  - **Dragging is tracked on `window`, not the handle.** A fast drag outsends
 *    pointer events to the handle element, and the divider would stick.
 *
 * A zoomed pane is not rendered *alone*: the tree renders as it always does and the
 * branches without the zoomed pane in them are hidden with `display: none`, exactly as
 * `TerminalSurface` hides the tabs you are not looking at. Two reasons, and the second is
 * the load-bearing one. Siblings keep their boxes, so nothing is animated to zero and
 * only the zoomed pane reflows. And they keep their *components*: rendering the zoomed
 * pane by itself unmounted every other pane in the tab, and `TerminalPane`'s unmount
 * closes the PTY — so ⇧⌘↵ ended every other shell in the tab and un-zooming started
 * fresh ones in their place, losing whatever was running. A hidden pane measures zero, and
 * `safeFit` declines to resize it: the `ResizeObserver` fits it when the box comes back.
 */

import { useCallback, useEffect, useRef } from "react";
import {
  listPanes,
  type PaneNode,
  type SplitDirection,
} from "../lib/panes";
import { clampPaneDim, useKeymap, useWorkspace } from "../lib/store";
import { TerminalPane } from "./TerminalPane";

interface Props {
  node: PaneNode;
  activePaneId: string | null;
  /** Set when one pane is zoomed; the rest of the tab is hidden, not unmounted. */
  zoomedPaneId: string | null;
  onFocus: (paneId: string) => void;
  onResize: (splitId: string, dividerIndex: number, delta: number) => void;
}

export function PaneTree({
  node,
  activePaneId,
  zoomedPaneId,
  onFocus,
  onResize,
}: Props) {
  // A zoom naming a pane that is not in this tree is not a zoom — it belongs to another
  // tab, or to a pane that has since closed.
  const zoomed = zoomedPaneId && listPanes(node).includes(zoomedPaneId) ? zoomedPaneId : null;

  if (node.type === "leaf") {
    return (
      <PaneLeaf
        paneId={node.paneId}
        active={activePaneId === node.paneId}
        onFocus={onFocus}
      />
    );
  }

  return (
    <div
      style={{
        display: "flex",
        flexDirection: node.direction,
        // Stretch, not centre: centring leaves the container's own background
        // showing as bands above and below each child.
        alignItems: "stretch",
        flex: 1,
        minWidth: 0,
        minHeight: 0,
      }}
    >
      {node.children.map((child, index) => {
        // The one branch that leads to the zoomed pane takes the whole split; the rest
        // are hidden rather than removed, so their shells keep running.
        const holdsZoom = zoomed !== null && listPanes(child).includes(zoomed);
        return (
          <div key={child.id} style={{ display: "contents" }}>
            {/* Nothing to drag while one pane fills the split. */}
            {index > 0 && zoomed === null && (
              <Divider
                direction={node.direction}
                onDrag={(delta) => onResize(node.id, index - 1, delta)}
              />
            )}
            <div
              style={{
                // Basis carries the ratio; grow stays at 0 so content cannot
                // influence a pane's size. The zoomed branch is the exception: it grows
                // into the space the hidden ones have given up.
                flexGrow: holdsZoom ? 1 : 0,
                flexShrink: 1,
                flexBasis: holdsZoom
                  ? "auto"
                  : `${(node.sizes[index] ?? 1 / node.children.length) * 100}%`,
                display: zoomed !== null && !holdsZoom ? "none" : "flex",
                minWidth: 0,
                minHeight: 0,
                overflow: "hidden",
              }}
            >
              <PaneTree
                node={child}
                activePaneId={activePaneId}
                zoomedPaneId={zoomed}
                onFocus={onFocus}
                onResize={onResize}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PaneLeaf({
  paneId,
  active,
  onFocus,
}: {
  paneId: string;
  active: boolean;
  onFocus: (paneId: string) => void;
}) {
  const exited = useWorkspace((s) => s.panes[paneId]?.exited ?? false);
  const remote = useWorkspace((s) => s.panes[paneId]?.remote ?? false);
  const dim = useWorkspace((s) => clampPaneDim(s.appearance.inactivePaneDim));
  // Null once the action has been unbound, and the notice then stops at "Process
  // exited." A pane carries no close control of its own, so with the chord gone the
  // only route left is closing the tab — which is a worse sentence to write than none,
  // and a chord that closes nothing is worse than both.
  const closeChord = useKeymap().keysFor("pane.close");

  return (
    <div
      className="col"
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        // The focused pane is marked by a hairline, not a glow or a shadow.
        //
        // It is deliberately not the focus ring, and it deliberately did not move with
        // it: `base.css`'s `:focus-visible` is 2px at `+2` and this stays 1px at `-1`.
        // A focus ring says which control a press acts on and is drawn outside the box
        // so it cannot be mistaken for the box's own edge. This says which of two or
        // four panes the keystrokes are going to, it is drawn *on* the well's border
        // pixel, and `[data-pane]` is given the well's radius in `base.css` precisely so
        // it follows the corner rather than cutting across it. Two pixels outside the
        // box would leave that corner and land in the divider between panes.
        //
        // The well's accent rather than the chrome's, because `outline-offset: -1` puts
        // this ring on the well's own border pixel — the dark side of the edge is what
        // it is read against under both chromes, and Paper's chrome accent is a dark
        // teal that all but disappears there. See `base.css`'s `[data-pane]` rule for
        // why the ring follows the well's corner at all.
        //
        // The trade, stated rather than hidden: a remote label or an exit notice takes
        // one `--h-20` rung off the top or bottom of this box, and there the ring
        // crosses chrome, not the well, and reads weaker under Paper. The well is the
        // rest of the pane in every case, which is the side of the trade worth having.
        outline: active ? "1px solid var(--tervin-well-accent)" : "none",
        outlineOffset: -1,
        position: "relative",
      }}
      data-pane={paneId}
    >
      {remote && (
        <div
          className="row pane-bar"
          // Height, inset and fill are `.pane-bar` in `base.css`, shared with the exit
          // notice below — the two bars framing one pane used to draw two different
          // greys. The edge stays here, because it is the half that differs: this bar
          // is above the well and rules along its bottom, that one is below it and
          // rules along its top.
          style={{ borderBottom: "1px solid var(--tervin-line)" }}
        >
          {/* A remote pane is labelled: a destructive command here is not the
              same action as the same command locally. */}
          <span className="label">remote</span>
        </div>
      )}
      <TerminalPane paneId={paneId} active={active} onFocus={() => onFocus(paneId)} />
      {exited && (
        <div
          className="row pane-bar"
          data-testid="pane-exited"
          style={{ borderTop: "1px solid var(--tervin-line)" }}
        >
          <span className="dot dot-muted" />
          <span className="meta">
            {closeChord ? `Process exited. ${closeChord} closes this pane.` : "Process exited."}
          </span>
        </div>
      )}
      {/*
        Inactive-pane dimming: a layer over the pane, not `opacity` on the pane itself.
        The pane holds xterm's canvas and, on the default renderer, a WebGL context, and
        a group opacity on that box makes the compositor re-blend the terminal on every
        frame it paints. A sibling layer composites once and leaves the grid alone.

        Mounted for the focused pane too, at zero, because that is what the fade in
        `base.css` runs on: a layer that only appeared on the pane losing focus would
        arrive already dimmed and there would be no transition to make. Nothing is
        rendered at all while the preference is off, which is the default — the layer is
        the cost of asking for it, not the resting state of every pane.
      */}
      {dim > 0 && (
        <div
          className="pane-dim"
          data-testid="pane-dim"
          style={{
            position: "absolute",
            inset: 0,
            // The terminal's background rather than the chrome's, so a light theme
            // fades a pane out toward its own paper instead of tinting it.
            background: "var(--tervin-well)",
            opacity: active ? 0 : dim,
            // Load-bearing. Clicking an inactive pane is how it becomes the active one,
            // and a layer that took the click would leave every dimmed pane
            // unreachable by mouse — including the click that would undim it.
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );
}

/**
 * A draggable divider.
 *
 * 5px hit area, teal while hovered or dragging, per the design system. Pointer
 * capture is on `window` so a fast drag cannot outrun the handle and leave the
 * divider stuck to the cursor.
 */
function Divider({
  direction,
  onDrag,
}: {
  direction: SplitDirection;
  onDrag: (delta: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      event.preventDefault();
      dragging.current = true;
      ref.current?.setAttribute("data-dragging", "true");

      // Measured against the parent, because the delta is a fraction of the
      // split's own extent rather than of the window.
      const parent = ref.current?.parentElement;
      const extent =
        direction === "row"
          ? (parent?.getBoundingClientRect().width ?? 1)
          : (parent?.getBoundingClientRect().height ?? 1);

      let last = direction === "row" ? event.clientX : event.clientY;

      const move = (e: PointerEvent) => {
        if (!dragging.current) return;
        const current = direction === "row" ? e.clientX : e.clientY;
        const delta = (current - last) / Math.max(extent, 1);
        last = current;
        if (delta !== 0) onDrag(delta);
      };

      const up = () => {
        dragging.current = false;
        ref.current?.removeAttribute("data-dragging");
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        document.body.style.cursor = "";
      };

      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      // Hold the resize cursor for the whole drag, even over a child pane.
      document.body.style.cursor = direction === "row" ? "col-resize" : "row-resize";
    },
    [direction, onDrag],
  );

  // Never leave a listener or a hijacked cursor behind on unmount.
  useEffect(() => {
    return () => {
      document.body.style.cursor = "";
    };
  }, []);

  return (
    <div
      ref={ref}
      className={direction === "row" ? "handle-col" : "handle-row"}
      onPointerDown={onPointerDown}
      role="separator"
      aria-orientation={direction === "row" ? "vertical" : "horizontal"}
      aria-label="Resize panes"
      tabIndex={0}
      // Keyboard resizing, so the divider is not mouse-only.
      onKeyDown={(e) => {
        const step = 0.02;
        if (direction === "row") {
          if (e.key === "ArrowLeft") onDrag(-step);
          else if (e.key === "ArrowRight") onDrag(step);
          else return;
        } else {
          if (e.key === "ArrowUp") onDrag(-step);
          else if (e.key === "ArrowDown") onDrag(step);
          else return;
        }
        e.preventDefault();
      }}
    />
  );
}
