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
import { Square } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  listPanes,
  paneNameId,
  RESIZE_STEP,
  type PaneNode,
  type SplitDirection,
} from "../lib/panes";
import { beginAxisDrag } from "../lib/drag";
import { clampPaneDim, paneWantsYou, useKeymap, useWorkspace, zoomHides } from "../lib/store";
import { programStatusWords, t } from "../lib/strings";
import { TerminalPane } from "./TerminalPane";

interface Props {
  node: PaneNode;
  activePaneId: string | null;
  /** Set when one pane is zoomed; the rest of the tab is hidden, not unmounted. */
  zoomedPaneId: string | null;
  onFocus: (paneId: string) => void;
  /** A keyboard nudge: a step relative to where the divider is now. */
  onResize: (splitId: string, dividerIndex: number, delta: number) => void;
  /** A pointer drag: where the divider should be, as a fraction of its split. */
  onMoveDivider: (splitId: string, dividerIndex: number, position: number) => void;
}

/**
 * The two bars a pane draws outside the well, above it or below it. Furniture standing
 * against the well rather than surfaces of their own, so both are one fill; `min-h-5`
 * holds the one-line case and lets a narrow pane wrap a second line instead of clipping.
 */
const PANE_BAR = "flex min-h-5 flex-none items-center gap-1.5 border-border bg-card px-2 py-0.5 leading-5";

export function PaneTree({
  node,
  activePaneId,
  zoomedPaneId,
  onFocus,
  onResize,
  onMoveDivider,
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
      // The box a divider inside this split measures itself against.
      //
      // It cannot be reached with `parentElement`: each child is wrapped in a
      // `display: contents` div below, so a divider's parent is that wrapper — an
      // element that generates no box, and whose `getBoundingClientRect` is therefore
      // either empty or the union of whatever it holds. Measuring against it put the
      // divider up to 129px from the pointer in a real window while every jsdom test
      // passed, because a stub on `parentElement` is a stub on the wrapper.
      data-split={node.id}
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
                onMove={(position) => onMoveDivider(node.id, index - 1, position)}
                onNudge={(delta) => onResize(node.id, index - 1, delta)}
              />
            )}
            <div
              style={{
                // Basis carries the ratio; flex-grow stays at 0 so content cannot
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
                onMoveDivider={onMoveDivider}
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
  // The pane with the keyboard is already being looked at, so it draws no ring.
  const wantsYou = useWorkspace((s) => !active && paneWantsYou(s, paneId));
  // What the program here says about itself (OSC 7501). Part of the pane's name whether
  // or not it has the keyboard: it is what the pane is, not a call for someone.
  const programStatus = useWorkspace((s) => s.panes[paneId]?.programStatus?.state);
  // How many panes a zoom on this one hides, said in its name as the header says it.
  const zoomHidden = useWorkspace((s) => zoomHides(s, paneId)?.hidden ?? 0);
  // Null once the action has been unbound, and the notice then stops at "Process
  // exited." A pane carries no close control of its own, so with the chord gone the
  // only route left is closing the tab — which is a worse sentence to write than none,
  // and a chord that closes nothing is worse than both.
  const closeChord = useKeymap().keysFor("pane.close");

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      data-pane={paneId}
      // A pane is a place, and until this it was not one a screen reader could find.
      //
      // What xterm publishes when screen-reader mode is on is a `role="list"` of the
      // rows *currently on the grid*, with no name on it — so a window split four ways
      // announced four identical unnamed lists and nothing that said which shell each
      // belonged to. `group` is the containing answer: entering one is announced with
      // its name, and the name is the pane's own head, so the two cannot disagree. Not
      // `region`, which is a landmark: four panes would be four entries in the landmark
      // rotor beside the four the whole workspace has, and the shape of the window would
      // be lost in the list of its panes.
      role="group"
      // The ring is drawn and so is silent: the words join the pane's name only while
      // it is asking, so entering the group says which pane wants someone.
      aria-labelledby={[
        paneNameId(paneId),
        programStatus && `${paneNameId(paneId)}-status`,
        wantsYou && `${paneNameId(paneId)}-waiting`,
        zoomHidden > 0 && `${paneNameId(paneId)}-zoom`,
      ]
        .filter(Boolean)
        .join(" ")}
      // The focused pane is marked by a hairline, not a glow or an elevation — and what that
      // hairline is lives in `tervin/app.css`'s `[data-split] [data-pane][data-focused]` rule (an attribute
      // selector, so it needs no class from this file), which carries the argument for its
      // weight, its offset and its colour. This is the state only.
      //
      // It used to be an inline `outline` here, which made this the one component in the
      // product permitted to write one; the exemption was kept honest by an assertion in
      // `accessibility.dom.test.tsx` naming this file and this line number. A state with
      // no per-pane value in it belongs in a rule, and now that no component writes an
      // outline at all that assertion is a set-equality against the empty list.
      //
      // `undefined` rather than `false`, because React renders the boolean as
      // `data-focused="false"` and an attribute selector would match it.
      data-focused={active || undefined}
      data-wants-you={wantsYou || undefined}
    >
      {wantsYou && (
        // `hidden`, which a name computed through `aria-labelledby` still reads, so the
        // words take no room and the terminal is not resized by a notification.
        <span id={`${paneNameId(paneId)}-waiting`} hidden>
          {/* Which kind of waiting: a blocked program is its own claim, and is said as one. */}
          {t(programStatus === "blocked" ? "pane.programWaiting" : "pane.waiting")}
        </span>
      )}
      {programStatus && (
        <span id={`${paneNameId(paneId)}-status`} hidden>
          {programStatusWords(programStatus)}
        </span>
      )}
      {zoomHidden > 0 && (
        <span id={`${paneNameId(paneId)}-zoom`} hidden>
          {t("pane.zoomed", { n: zoomHidden })}
        </span>
      )}
      {remote && (
        <div
          data-slot="pane-bar"
          // Shared with the exit notice below, so the two bars framing one pane are one
          // grey. The edge is the half that differs: this bar is above the well and rules
          // along its bottom, that one is below it and rules along its top.
          className={cn(PANE_BAR, "border-b")}
        >
          {/* A remote pane is labelled: a destructive command here is not the
              same action as the same command locally. */}
          <span className="text-xs font-medium text-muted-foreground">remote</span>
        </div>
      )}
      <TerminalPane paneId={paneId} active={active} onFocus={() => onFocus(paneId)} />
      {exited && (
        <div
          data-slot="pane-bar"
          className={cn(PANE_BAR, "border-t")}
          data-testid="pane-exited"
        >
          <Square aria-hidden className="size-3 flex-none text-muted-foreground" />
          <span className="text-xs text-muted-foreground">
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
        `transition-opacity` below runs on: a layer that only appeared on the pane losing focus would
        arrive already dimmed and there would be no transition to make. Nothing is
        rendered at all while the preference is off, which is the default — the layer is
        the cost of asking for it, not the resting state of every pane.
      */}
      {dim > 0 && (
        <div
          className="transition-opacity duration-150"
          data-testid="pane-dim"
          style={{
            position: "absolute",
            inset: 0,
            // The terminal's background rather than the page's, so a light theme
            // fades a pane out toward its own paper instead of tinting it.
            background: "var(--terminal)",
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
 * 5px line, 15px hit area, teal while hovered or dragging, per the design system.
 *
 * The drag is `beginAxisDrag`, which tracks the pointer absolutely; what this adds is
 * the split's own extent as the denominator, because a divider's position is a
 * fraction of the split it is in and not of the window. That box is found with
 * `closest("[data-split]")` and deliberately not with `parentElement`: each child of a
 * split is wrapped in a `display: contents` div, which generates no box, so a divider's
 * parent is an element with no width to be a fraction of.
 *
 * `onMove` receives that fraction. It used to receive an increment, and the difference
 * is the defect: see `setDividerPosition` in `../lib/panes`, which explains what the
 * accumulated form did when a drag reached a clamp.
 */
function Divider({
  direction,
  onMove,
  onNudge,
}: {
  direction: SplitDirection;
  onMove: (position: number) => void;
  onNudge: (delta: number) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  // A "row" split puts its panes side by side, so its divider is a vertical line.
  const columns = direction === "row";
  // Ending a drag that is still live when this unmounts. Zooming a pane removes every
  // divider in the tab mid-gesture, and listeners left behind by an element that no
  // longer exists go on resizing a split nobody is touching.
  const cancel = useRef<(() => void) | null>(null);

  const onPointerDown = useCallback(
    (event: React.PointerEvent) => {
      const handle = ref.current;
      // `closest`, never `parentElement`: see `data-split` on the split's flex box.
      const container = handle?.closest("[data-split]");
      if (!handle || !container) return;
      event.preventDefault();

      cancel.current?.();
      handle.setAttribute("data-dragging", "true");
      cancel.current = beginAxisDrag({
        event: event.nativeEvent,
        handle,
        container,
        axis: direction === "row" ? "x" : "y",
        onMove: (position, extent) => onMove(position / extent),
        onEnd: () => {
          handle.removeAttribute("data-dragging");
          cancel.current = null;
        },
      });
    },
    [direction, onMove],
  );

  // Never leave a live drag behind on unmount; `beginAxisDrag` restores the cursor and
  // the selection it borrowed as part of ending.
  useEffect(() => {
    return () => {
      cancel.current?.();
    };
  }, []);

  return (
    <div
      ref={ref}
      className={cn(
        "relative flex-none bg-border transition-colors hover:bg-primary data-[dragging=true]:bg-primary",
        // A 5px line is the right thing to see and the wrong thing to hit: the pseudo-element
        // widens the grab area to 15px without thickening the line, and a press on it is
        // delivered to this element, so the pointer handler needs no change.
        columns
          ? "w-[5px] cursor-col-resize after:absolute after:-inset-x-[5px] after:inset-y-0 after:cursor-col-resize after:content-['']"
          : "h-[5px] cursor-row-resize after:absolute after:inset-x-0 after:-inset-y-[5px] after:cursor-row-resize after:content-['']",
      )}
      onPointerDown={onPointerDown}
      role="separator"
      aria-orientation={direction === "row" ? "vertical" : "horizontal"}
      aria-label="Resize panes"
      tabIndex={0}
      // Keyboard resizing, so the divider is not mouse-only.
      onKeyDown={(e) => {
        // The resize chords' step, so a focused divider and ⌃⌘arrow move it alike.
        const step = RESIZE_STEP;
        if (direction === "row") {
          if (e.key === "ArrowLeft") onNudge(-step);
          else if (e.key === "ArrowRight") onNudge(step);
          else return;
        } else {
          if (e.key === "ArrowUp") onNudge(-step);
          else if (e.key === "ArrowDown") onNudge(step);
          else return;
        }
        e.preventDefault();
      }}
    />
  );
}
