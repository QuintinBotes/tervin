/**
 * What `PaneTree` draws for a split whose panes stand behind one another, and for a row of columns
 * that scrolls (#1030): the row of tabs over either, and the box that scrolls.
 */

import { useCallback, useContext, useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { PaneTab, PaneTabs } from "../design/tervin/PaneTabs";
import { useMasked } from "../lib/cover";
import { columnsAt, insteadOf } from "../lib/innertabs";
import { listPanes, type PaneNode } from "../lib/panes";
import { paneWantsYou, tabDisplayTitle, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { PaneChromeContext } from "./panechrome";

type Split = Extract<PaneNode, { type: "split" }>;

export function SplitTabs({ node, activePaneId }: { node: Split; activePaneId: string | null }) {
  const chrome = useContext(PaneChromeContext);
  const panes = listPanes(node);
  const waits = useWorkspace((s) => panes.filter((id) => id !== activePaneId && paneWantsYou(s, id)).join(" "));
  const waiting = waits ? waits.split(" ") : [];
  const go = (paneId: string) => useWorkspace.getState().setActivePane(paneId);
  const { front } = node;
  return (
    <PaneTabs
      label={t(front === undefined ? "innerTabs.columns" : "innerTabs.label")}
      waiting={waiting.length}
      onWaiting={() => go(waiting[0]!)}
      onNew={front !== undefined && chrome ? () => void chrome.act(front, "pane.tab.new") : null}
    >
      {panes.map((id) => (
        <OneTab
          key={id}
          paneId={id}
          current={id === (front ?? activePaneId)}
          waiting={waiting.includes(id)}
          onGo={() => go(id)}
        />
      ))}
    </PaneTabs>
  );
}

function OneTab(props: { paneId: string; current: boolean; waiting: boolean; onGo: () => void }) {
  const { paneId } = props;
  const masked = useMasked();
  const name = useWorkspace((s) => {
    const pane = s.panes[paneId];
    if (!pane) return "";
    const alone = { id: paneId, title: pane.title, titlePinned: false, root: null, activePaneId: paneId, zoomedPaneId: null };
    return pane.name ?? tabDisplayTitle(alone, s.panes);
  });
  const cwd = useWorkspace((s) => s.panes[paneId]?.cwd ?? "");
  const broadcast = useWorkspace((s) => s.broadcast?.paneIds.includes(paneId) ?? false);
  return <PaneTab {...props} name={masked(name)} title={masked(cwd ? `${name}\n${cwd}` : name)} broadcast={broadcast} />;
}

/** How long a scroll has to be still before it counts as done: one that glides sends an event a frame. */
const STILL_MS = 100;
/** The divider's own width, which stands between two columns. */
export const DIVIDER = 5;

export function Columns({
  node,
  activePaneId,
  zoomed,
  shown,
  style,
  onFocus,
  children,
}: {
  node: Split;
  activePaneId: string | null;
  zoomed: string | null;
  shown: boolean;
  style: CSSProperties;
  onFocus: (paneId: string) => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const panes = listPanes(node).join(" ");
  const active = activePaneId && panes.split(" ").includes(activePaneId) ? activePaneId : null;
  const now = useRef({ node, active, zoomed, onFocus });
  now.current = { node, active, zoomed, onFocus };

  /** Bring the column with the keyboard on screen whole, by the shortest way. */
  const reveal = useCallback(() => {
    const el = box.current;
    const pane = now.current.active;
    const column = pane && el?.querySelector(`[data-pane="${CSS.escape(pane)}"]`)?.closest("[data-column]");
    if (!el || !column) return;
    const [out, at] = [el.getBoundingClientRect(), column.getBoundingClientRect()];
    if (at.left < out.left || at.width > out.width) el.scrollLeft += at.left - out.left;
    else if (at.right > out.right) el.scrollLeft += at.right - out.right;
  }, []);

  /** Keep where it came to rest. After the person's own scroll the keyboard follows what they look at. */
  const rest = useCallback((byHand: boolean) => {
    const el = box.current;
    const column = el?.querySelector<HTMLElement>(":scope > div > [data-column]");
    const { node, active, zoomed, onFocus } = now.current;
    if (!el || !column || el.clientWidth < 2 || zoomed) return;
    if (!byHand) reveal();
    const view = { left: el.scrollLeft / el.clientWidth, width: (column.offsetWidth + DIVIDER) / el.clientWidth };
    columnsAt(useWorkspace, node.id, view);
    // Not while something else is being typed in: the prompt box, a name.
    const typing = document.activeElement;
    if (!active || (typing && typing !== document.body && !el.contains(typing))) return;
    const instead = insteadOf(node, active, view);
    if (instead) onFocus(instead);
  }, [reveal]);

  // Before the browser reports any scroll of its own, so one that a hidden tab lost is not read as the person's.
  useLayoutEffect(() => {
    if (shown) rest(false);
  }, [active, zoomed, shown, panes, rest]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let still = 0;
    const onScroll = () => {
      window.clearTimeout(still);
      still = window.setTimeout(() => rest(true), STILL_MS);
    };
    // Sideways over a terminal, which has no sideways of its own and would keep the event.
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      if (!(event.target instanceof Element) || !event.target.closest(".xterm")) return;
      event.preventDefault();
      event.stopPropagation();
      el.scrollLeft += event.deltaX;
    };
    el.addEventListener("scroll", onScroll);
    el.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => {
      window.clearTimeout(still);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onWheel, { capture: true });
    };
  }, [rest]);

  // A width that changed, of the columns or of the window, can leave the keyboard's column out of sight.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const sized = new ResizeObserver(() => rest(false));
    sized.observe(el);
    return () => sized.disconnect();
  }, [rest]);
  useEffect(() => {
    const later = window.setTimeout(() => rest(false), STILL_MS);
    return () => window.clearTimeout(later);
  }, [node.columns, rest]);

  return (
    <div ref={box} data-split={node.id} data-columns="" style={{ ...style, overflowX: "auto", overflowY: "hidden", overscrollBehaviorX: "contain" }}>
      {children}
    </div>
  );
}
