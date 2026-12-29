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
 * `safeFit` declines to resize it: the `ResizeObserver` fits it when the box comes back. A
 * pane behind another in a split with tabs (#1030) is hidden the same way, for the same reasons.
 */

import { useCallback, useEffect, useRef, type CSSProperties } from "react";
import { Square } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  listPanes,
  paneNameId,
  RESIZE_STEP,
  type DropEdge,
  type PaneNode,
  type SplitDirection,
} from "../lib/panes";
import { usePaneGround } from "../lib/paneground";
import { beginAxisDrag } from "../lib/drag";
import { beginPointerDrag } from "../lib/reorder";
import { putBack } from "../lib/asides";
import { columnsTo } from "../lib/innertabs";
import { PagePane } from "./PagePane";
import { ThreadPane } from "./ThreadPane";
import { asideTargetAt, floatTargetAt, type AsideTarget, type Zone } from "./asidedrag";
import { clampPaneDim, paneWantsYou, useKeymap, useWorkspace, zoomHides } from "../lib/store";
import { programStatusWords, t } from "../lib/strings";
import { FilePane } from "./FilePane";
import { Columns, DIVIDER, SplitTabs } from "./InnerTabs";
import { TerminalPane, dropOutside } from "./TerminalPane";

interface Props {
  node: PaneNode;
  activePaneId: string | null;
  /** Set when one pane is zoomed; the rest of the tab is hidden, not unmounted. */
  zoomedPaneId: string | null;
  /** False while this tree is hidden: another tab, another surface, or another pane's zoom. */
  shown?: boolean;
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
  shown = true,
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
        shown={shown}
        onFocus={onFocus}
      />
    );
  }

  const { front, columns } = node;
  // In front in a split with tabs. A zoom is of the pane in front, so it is that one here too.
  const behind = (child: PaneNode) => front !== undefined && !listPanes(child).includes(zoomed ?? front);
  const style: CSSProperties = {
    display: "flex",
    flexDirection: node.direction,
    // Stretch, not centre: centring leaves the container's own background
    // showing as bands above and below each child.
    alignItems: "stretch",
    flex: 1,
    minWidth: 0,
    minHeight: 0,
  };
  const inside = node.children.map((child, index) => {
    // The one branch that leads to the zoomed pane takes the whole split; the rest
    // are hidden rather than removed, so their shells keep running. A pane behind another
    // in a split with tabs is hidden the same way.
    const holdsZoom = zoomed !== null && listPanes(child).includes(zoomed);
    const hidden = (zoomed !== null && !holdsZoom) || behind(child);
    const whole = holdsZoom || front !== undefined;
    return (
      <div key={child.id} style={{ display: "contents" }}>
        {/* Nothing to drag while one pane fills the split. */}
        {index > 0 && zoomed === null && front === undefined && (
          <Divider
            direction={node.direction}
            onMove={(position, px) =>
              columns === undefined
                ? onMoveDivider(node.id, index - 1, position)
                : columnsTo(useWorkspace, node.id, (px - (index - 1) * DIVIDER) / index)
            }
            onNudge={(delta) => onResize(node.id, index - 1, delta)}
          />
        )}
        <div
          data-column={columns === undefined ? undefined : ""}
          style={{
            // Basis carries the ratio; flex-grow stays at 0 so content cannot
            // influence a pane's size. The zoomed branch is the exception: it grows
            // into the space the hidden ones have given up. So is the pane in front of others.
            flexGrow: whole ? 1 : 0,
            // A column keeps its width, and the row scrolls.
            flexShrink: columns !== undefined && !whole ? 0 : 1,
            flexBasis: whole
              ? "auto"
              : columns !== undefined
                ? `min(${columns}px, 100%)`
                : `${(node.sizes[index] ?? 1 / node.children.length) * 100}%`,
            display: hidden ? "none" : "flex",
            minWidth: 0,
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          <PaneTree
            node={child}
            activePaneId={activePaneId}
            zoomedPaneId={zoomed}
            shown={shown && !hidden}
            onFocus={onFocus}
            onResize={onResize}
            onMoveDivider={onMoveDivider}
          />
        </div>
      </div>
    );
  });
  if (front !== undefined || columns !== undefined) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SplitTabs node={node} activePaneId={activePaneId} />
        {columns === undefined ? (
          <div data-split={node.id} style={style}>
            {inside}
          </div>
        ) : (
          <Columns {...{ node, activePaneId, zoomed, shown, style, onFocus }}>{inside}</Columns>
        )}
      </div>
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
      style={style}
    >
      {inside}
    </div>
  );
}

function PaneLeaf({
  paneId,
  active,
  shown,
  onFocus,
}: {
  paneId: string;
  active: boolean;
  shown: boolean;
  onFocus: (paneId: string) => void;
}) {
  const exited = useWorkspace((s) => s.panes[paneId]?.exited ?? false);
  const content = useWorkspace((s) => s.panes[paneId]?.content);
  const remote = useWorkspace((s) => s.panes[paneId]?.remote ?? false);
  const dim = useWorkspace((s) => clampPaneDim(s.appearance.inactivePaneDim));
  // The pane with the keyboard is already being looked at, so it draws no ring.
  const wantsYou = useWorkspace((s) => !active && paneWantsYou(s, paneId));
  // What the program here says about itself (OSC 7501). Part of the pane's name whether
  // or not it has the keyboard: it is what the pane is, not a call for someone.
  const programStatus = useWorkspace((s) => s.panes[paneId]?.programStatus?.state);
  const agentPaused = useWorkspace((s) => s.panes[paneId]?.agentPaused);
  // How many panes a zoom on this one hides, said in its name as the header says it.
  const zoomHidden = useWorkspace((s) => zoomHides(s, paneId)?.hidden ?? 0);
  // Null once the action has been unbound, and the notice then stops at "Process
  // exited." A pane carries no close control of its own, so with the chord gone the
  // only route left is closing the tab — which is a worse sentence to write than none,
  // and a chord that closes nothing is worse than both.
  const closeChord = useKeymap().keysFor("pane.close");
  const ground = usePaneGround(paneId);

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
        agentPaused && `${paneNameId(paneId)}-paused`,
        wantsYou && `${paneNameId(paneId)}-waiting`,
        zoomHidden > 0 && `${paneNameId(paneId)}-zoom`,
      ]
        .filter(Boolean)
        .join(" ")}
      // The focused pane is marked by a hairline, not a glow or an elevation — and what that
      // hairline is lives in `tervin/terminal.css`'s `[data-split] [data-pane][data-focused]` rule (an attribute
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
      {agentPaused && (
        <span id={`${paneNameId(paneId)}-paused`} hidden>
          {t("pane.agentPaused.title")}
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
          <span className="text-xs font-medium text-muted-foreground">{t("paneTree.remote")}</span>
        </div>
      )}
      {content?.kind === "file" ? (
        <FilePane paneId={paneId} path={content.path} active={active} shown={shown} onFocus={() => onFocus(paneId)} />
      ) : content?.kind === "thread" ? (
        <ThreadPane paneId={paneId} threadId={content.threadId} active={active} shown={shown} onFocus={() => onFocus(paneId)} />
      ) : content?.kind === "page" ? (
        <PagePane key={paneId} paneId={paneId} content={content} active={active} shown={shown} onFocus={() => onFocus(paneId)} />
      ) : (
        <TerminalPane paneId={paneId} active={active} shown={shown} onFocus={() => onFocus(paneId)} />
      )}
      {exited && (
        <div
          data-slot="pane-bar"
          className={cn(PANE_BAR, "border-t")}
          data-testid="pane-exited"
        >
          <Square aria-hidden className="size-3 flex-none text-muted-foreground" />
          <span className="text-xs text-muted-foreground">
            {closeChord ? t("paneTree.processExitedClosesThisPane", { closeChord }) : t("paneTree.processExited")}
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
            ...ground,
            background: "var(--terminal)",
            opacity: active ? 0 : dim,
            // Load-bearing. Clicking an inactive pane is how it becomes the active one,
            // and a layer that took the click would leave every dimmed pane
            // unreachable by mouse — including the click that would undim it.
            pointerEvents: "none",
          }}
        />
      )}
      {/*
        The focus hairline and the ring, drawn by `tervin/terminal.css` on this layer rather than
        on the pane itself. An outline on `[data-pane]` is painted before its positioned
        children, and `.terminal-surface` is positioned and opaque, so it covered both (#204).
        Last, so it is painted after the well and the dimming layer.
      */}
      <div data-pane-ring aria-hidden style={ground} />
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
export function Divider({
  direction,
  onMove,
  onNudge,
  onEven = () => useWorkspace.getState().equalizeTab(),
}: {
  direction: SplitDirection;
  onEven?: () => void;
  /** `px` is from the start of what the split holds, which for columns that scroll is not its edge. */
  onMove: (position: number, px: number) => void;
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
        onMove: (position, extent) => onMove(position / extent, position + container.scrollLeft),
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
      // The tab's every split, as ⌃⌘= does: one gesture and its chord, one result.
      onDoubleClick={onEven}
      role="separator"
      aria-orientation={direction === "row" ? "vertical" : "horizontal"}
      aria-label={t("paneTree.resizePanes")}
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

/**
 * How deep a pane's edge zone is, as a fraction of the pane (spec 051, US6).
 *
 * A quarter on each side leaves the centre half the pane's area, so a swap is the easy
 * drop and a split beside it the deliberate one: the band nearest the pointer wins, and a
 * pointer a quarter or more from every edge is in the centre.
 */
export const DROP_EDGE = 0.25;

/** Where a carried pane would land, and the box the zone is drawn over. */
type PaneDropTarget =
  | ({ box: DOMRect } & ({ paneId: string; edge: DropEdge } | { tabId: string }))
  | AsideTarget;

/** Half-open, as `itemUnderPointer` is, so two boxes sharing an edge cannot both claim it. */
function inside(box: DOMRect, x: number, y: number): boolean {
  return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
}

/** Which of a pane's five zones a point is in. */
function edgeAt(box: DOMRect, x: number, y: number): DropEdge {
  const fx = (x - box.left) / box.width;
  const fy = (y - box.top) / box.height;
  const nearest = (
    [
      ["left", fx],
      ["right", 1 - fx],
      ["top", fy],
      ["bottom", 1 - fy],
    ] as [DropEdge, number][]
  ).reduce((a, b) => (b[1] < a[1] ? b : a));
  return nearest[1] < DROP_EDGE ? nearest[0] : "centre";
}

/**
 * What is under the pointer: a tab in the strip, or a pane of the carried pane's own tab.
 *
 * Boxes rather than `elementFromPoint`, for the reason `lib/reorder.ts` gives. A pane in a
 * tab nobody is looking at, or behind a zoom, is `display: none` and measures zero, so it
 * never contains the pointer. The carried pane and its own tab are where it already is.
 */
function dropTargetAt(
  paneId: string,
  x: number,
  y: number,
  whole: boolean,
): PaneDropTarget | null {
  const home = useWorkspace
    .getState()
    .tabs.find((t) => t.root && listPanes(t.root).includes(paneId));
  for (const el of document.querySelectorAll("[data-tab]")) {
    const box = el.getBoundingClientRect();
    if (!inside(box, x, y)) continue;
    const tabId = el.getAttribute("data-tab")!;
    return tabId === home?.id ? null : { tabId, box };
  }
  const panes = home?.root && !whole ? listPanes(home.root) : [];
  for (const el of document.querySelectorAll("[data-pane]")) {
    const id = el.getAttribute("data-pane")!;
    if (!panes.includes(id)) continue;
    const box = el.getBoundingClientRect();
    if (!inside(box, x, y)) continue;
    // A column scrolled away still has a box, under whatever stands beside the row.
    const row = el.closest("[data-columns]");
    if (row && !inside(row.getBoundingClientRect(), x, y)) continue;
    return id === paneId ? null : { paneId: id, edge: edgeAt(box, x, y), box };
  }
  return null;
}

/** The zone's own rectangle: the band on that edge, the centre half, or the tab. */
function zoneBox(target: PaneDropTarget): Zone {
  const d = DROP_EDGE;
  if (!("edge" in target)) return target.box;
  const b = target.box;
  switch (target.edge) {
    case "left":
      return { left: b.left, top: b.top, width: b.width * d, height: b.height };
    case "right":
      return { left: b.right - b.width * d, top: b.top, width: b.width * d, height: b.height };
    case "top":
      return { left: b.left, top: b.top, width: b.width, height: b.height * d };
    case "bottom":
      return { left: b.left, top: b.bottom - b.height * d, width: b.width, height: b.height * d };
    case "centre":
      return {
        left: b.left + b.width * d,
        top: b.top + b.height * d,
        width: b.width * (1 - 2 * d),
        height: b.height * (1 - 2 * d),
      };
  }
}

/** The drag in progress, so a second press cannot leave the first one's listeners behind. */
let liveDrag: (() => void) | null = null;

/**
 * Carry a pane by its header onto another pane or a tab (spec 051, US6).
 *
 * The gesture is the strip's (`beginPointerDrag`: its threshold, its capture, its Escape).
 * The zone is one element made when the drag begins and removed when it ends, positioned
 * from the pointer handler and never through React state, as `Divider` writes its drag
 * (FR-014): the store changes once, on the drop. A 2px `--primary` border over the target,
 * no glow and no ghost. Fixed to the viewport, so one element can stand over a pane or a
 * tab in the strip; nothing above the panes has a transform to move it off.
 *
 * `whole` is the bar on a docked or floating pane, which carries all that stands there (#930).
 */
export function beginPaneDrag(
  paneId: string,
  press: { clientX: number; clientY: number; pointerId: number },
  handle: Element,
  whole = false,
): void {
  liveDrag?.();
  let zone: HTMLDivElement | null = null;
  const body = document.body;
  const previousSelect = body.style.userSelect;
  const end = () => {
    zone?.remove();
    zone = null;
    body.style.userSelect = previousSelect;
    liveDrag = null;
  };
  liveDrag = beginPointerDrag<PaneDropTarget>({
    origin: press,
    handle,
    locate: (x, y, event) =>
      asideTargetAt(paneId, press, x, y, event.altKey, whole) ??
      dropTargetAt(paneId, x, y, whole) ??
      floatTargetAt(paneId, press, x, y, whole),
    same: (a, b) =>
      "drop" in a && "drop" in b
        ? a.key === b.key
        : "edge" in a && "edge" in b
        ? a.paneId === b.paneId && a.edge === b.edge
        : "tabId" in a && "tabId" in b && a.tabId === b.tabId,
    onStart: () => {
      // A drag that selects the header text it passes over reads as a page, not a window.
      body.style.userSelect = "none";
      zone = document.createElement("div");
      zone.setAttribute("data-testid", "pane-drop-zone");
      zone.setAttribute("aria-hidden", "true");
      zone.className = "pointer-events-none fixed z-50 rounded-md border-2 border-primary";
      zone.hidden = true;
      body.append(zone);
    },
    onOver: (target) => {
      if (!zone) return;
      zone.hidden = target === null;
      if (!target) return;
      zone.dataset.zone = "drop" in target ? target.zone : "edge" in target ? target.edge : "tab";
      const { left, top, width, height } = zoneBox(target);
      Object.assign(zone.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`,
      });
    },
    onDrop: (target) => {
      end();
      const store = useWorkspace.getState();
      if ("drop" in target) target.drop();
      else if ("edge" in target) store.dropPane(paneId, target.paneId, target.edge);
      else if (whole) putBack(useWorkspace, paneId, target.tabId);
      else store.movePaneToTab(paneId, target.tabId);
    },
    onCancel: end,
    onOutside: () => {
      const all = useWorkspace.getState().tabs.find((tab) => tab.root && listPanes(tab.root).includes(paneId));
      void dropOutside([whole && all ? { tabId: all.id } : { paneId }]);
    },
  });
}
