/**
 * Terminal: three columns, and the middle one is the well.
 *
 * Threads at 280 on the leading edge, the panes with their tab strip and the composer
 * under them, and the dock at 360 on the trailing edge. Both side columns collapse and
 * both remember it; the centre never does, because a surface whose centre can be closed is
 * not this surface.
 *
 * **Hidden, never unmounted.** `App.tsx` keeps this surface in the document with
 * `display: none` while another one is in front, because unmounting a `TerminalPane` closes
 * its PTY: looking at History used to kill the command you went there to read about. Two
 * things follow from that and both are load-bearing here.
 *
 * A tab that has never been on screen has no terminal mounted at all. `everShown` is a ref
 * written during render rather than in an effect, because it has to be true *for this
 * render*: deciding it afterwards would leave a newly selected tab blank for a frame while
 * its terminal mounted. Writing it is idempotent, so a double-invoked render changes
 * nothing.
 *
 * `display: none` rather than an off-screen position, so a hidden pane measures zero,
 * `safeFit` declines to resize it, and its shell is never told about a size change it
 * cannot see. `ResizeObserver` fires again when the box comes back, which is the fit.
 *
 * **Three properties this stack and every ancestor of it may never gain.** No `filter`, no
 * `transform`, no `opacity` below 1. xterm's canvas and WebGL renderers draw into their own
 * layers, and any of the three forces the compositor to rasterise that layer through a
 * second pass: on WebGL it drops the fast path outright, and on canvas it resamples the
 * grid, which is a terminal rendered blurry. `PaneTree`'s inactive-pane dim is the shape a
 * fade has to take instead: a sibling layer over the pane, composited once.
 *
 * **`backdrop-filter` is a fourth property and it is not here either.** Phase 2d's form A
 * was briefed to wrap this stack in a glass panel, so that the glass the design draws on a
 * Block could live somewhere a decoration cannot put it. It does not, and three things in
 * this tree said so before the code was written: `app.zones.dom.test.tsx` walks this chain
 * for `backdrop-filter` by name and for a border, because the v3 shell decided the well
 * *is* the surface rather than a rectangle placed on a page; and `themes.ts`
 * states that blur over a flat background does not show, which is what sits
 * behind this stack. A pass per frame that shows nothing is decoration claiming a
 * material. `docs/ARCHITECTURE.md` carries the whole argument.
 */

import { memo, useEffect, useRef, type CSSProperties } from "react";
import { ExplorerColumn, runAction, TabStrip } from "../../App";
import { beginPaneDrag, Divider, PaneTree } from "../../components/PaneTree";
import { followPointer } from "../../lib/focusfollows";
import { PaneChromeContext, type PaneChrome } from "../../components/panechrome";
import { SearchOverlay } from "../../components/SearchOverlay";
import { Shortcut } from "../../components/Shortcut";
import { BackgroundTasks, InspectorToggle, Readouts, ReturnLink } from "./Readouts";
import { useKeymap, useWorkspace, type Tab } from "../../lib/store";
import { BETWEEN_DOCKS, dockSize, FIRST_DOCK, shownTabs, stacked, type Aside } from "../../lib/spaces";
import { putBack, setAside } from "../../lib/asides";
import { listPanes } from "../../lib/panes";
import { AsideBar } from "../../design/tervin/AsideBar";
import { beginBoxResize } from "../../components/asidedrag";
import { t } from "../../lib/strings";
import { SpaceNames } from "./SpaceNames";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSpokenTag } from "../../lib/language";
import { Composer } from "./Composer";
import { Dock } from "./Dock";
import { ThreadsColumn } from "./ThreadsColumn";
import { isInFront, useTerminalSurface, type TerminalSurfaceProps } from "./useTerminalSurface";

/** What a pane's header asks of the workspace: the actions the keymap's chords run. */
const PANE_CHROME: PaneChrome = {
  split: (paneId) => {
    useWorkspace.getState().setActivePane(paneId);
    runAction("pane.split.right", paneId);
  },
  close: (paneId) => runAction("pane.close", paneId),
  readouts: (paneId) => <Readouts paneId={paneId} />,
  // Focused first, because a split, a zoom and a detach act on the focused pane, and a
  // menu opened on a pane is about that pane whichever one has the keyboard.
  act: (paneId, action) => {
    useWorkspace.getState().setActivePane(paneId);
    return runAction(action, paneId);
  },
  beginDrag: beginPaneDrag,
};

/** The well's tracks while something is docked. Only the docks there are get one (#930). */
function docked(asides: Aside[]): CSSProperties | undefined {
  const size = (side: string) =>
    asides.find((aside) => aside.kind === "dock" && aside.side === side) as { size: number } | undefined;
  const left = size("left")?.size;
  const right = size("right")?.size;
  const bottom = size("bottom")?.size;
  if (left === undefined && right === undefined && bottom === undefined) return undefined;
  // Docks on both sides can ask for more than there is; the tab between them keeps something.
  const middle = Math.max(BETWEEN_DOCKS, 1 - (left ?? 0) - (right ?? 0));
  const columns: [string, number | undefined][] = [["left", left], ["tab", middle], ["right", right]];
  const drawn = columns.filter((one): one is [string, number] => one[1] !== undefined);
  const share = (n: number) => `minmax(0, ${n}fr)`;
  return {
    display: "grid",
    gridTemplateColumns: drawn.map(([, n]) => share(n)).join(" "),
    gridTemplateRows: bottom === undefined ? share(1) : `${share(1 - bottom)} ${share(bottom)}`,
    gridTemplateAreas: [
      `"${drawn.map(([name]) => name).join(" ")}"`,
      ...(bottom === undefined ? [] : [`"${drawn.map(() => "bottom").join(" ")}"`]),
    ].join(" "),
  };
}

const percent = (n: number) => `${n * 100}%`;

/**
 * The box one tab record is drawn in: the tab's own, a dock's, or a floating one. `over` is how many
 * floating ones it lies on, and -1 where it would cover the pane with the keyboard and is not drawn.
 */
function frame({ aside }: Tab, shown: boolean, active: boolean, over: number): { className: string; style?: CSSProperties } {
  const flow = shown ? "flex" : "hidden";
  if (!aside) return { className: `min-h-0 min-w-0 flex-1 ${flow}`, style: { gridArea: "tab" } };
  if (aside.kind === "dock") {
    const edge = { left: "pr-[5px]", right: "pl-[5px]", bottom: "pt-[5px]" }[aside.side];
    return { className: `relative min-h-0 min-w-0 flex-col ${edge} ${flow}`, style: { gridArea: aside.side } };
  }
  const { x, y, w, h } = aside.box;
  return {
    // Hidden and not removed: it keeps its size, so its shell is told nothing.
    className: `absolute flex-col overflow-hidden rounded-md border shadow-lg ${
      active ? "border-primary" : "border-border"
    } ${over < 0 ? "invisible" : ""} ${flow}`,
    // Over every layer a pane has (5 to 8) and under Find in terminal (60).
    style: { left: percent(x), top: percent(y), width: percent(w), height: percent(h), zIndex: 10 + Math.min(over, 40) },
  };
}

/** The one edge of a dock that moves. */
function DockEdge({ tab, aside }: { tab: string; aside: Extract<Aside, { kind: "dock" }> }) {
  const { side, size } = aside;
  const put = (to: number) => setAside(useWorkspace, tab, { ...aside, size: dockSize(to) });
  const place = {
    left: "inset-y-0 right-0",
    right: "inset-y-0 left-0",
    bottom: "inset-x-0 top-0 flex-col",
  }[side];
  return (
    <div className={`absolute z-10 flex items-stretch ${place}`}>
      <Divider
        direction={side === "bottom" ? "column" : "row"}
        onMove={(position) => put(side === "left" ? position : 1 - position)}
        onNudge={(delta) => put(size + (side === "left" ? delta : -delta))}
        onEven={() => put(FIRST_DOCK)}
      />
    </div>
  );
}

/**
 * Memoised, and every field read through its own selector, because this draws every pane.
 * `App` subscribes to the whole store and re-renders on any change to it; a Thread streaming
 * for hours changes it several times a second, and without both of these each event ran
 * every `TerminalPane`'s render (`one_agent_event_renders_no_pane`).
 */
export const TerminalSurface = memo(function TerminalSurface(props: TerminalSurfaceProps) {
  useSpokenTag();
  const front = isInFront(props);
  const tabBarPosition = useWorkspace((s) => s.appearance.tabBarPosition);
  const stripHidden = useWorkspace((s) => s.appearance.tabStripHidden);
  const explorerVisible = useWorkspace((s) => s.appearance.explorerVisible);
  const explorerSide = useWorkspace((s) => s.appearance.explorerSide);
  const tabs = useWorkspace((s) => s.tabs);
  const activeTabId = useWorkspace((s) => s.activeTabId);
  const fronts = useWorkspace((s) => s.fronts);
  const searchOpen = useWorkspace((s) => s.searchOpen);
  const setActivePane = useWorkspace((s) => s.setActivePane);
  const resizeFocusedSplit = useWorkspace((s) => s.resizeFocusedSplit);
  const moveFocusedDivider = useWorkspace((s) => s.moveFocusedDivider);
  const followsMouse = useWorkspace((s) => s.appearance.focusFollowsMouse);
  useEffect(() => (followsMouse ? followPointer() : undefined), [followsMouse]);
  const layout = useTerminalSurface();
  const keymap = useKeymap();
  const tabsVertical = tabBarPosition === "left" || tabBarPosition === "right";
  const activeTab = tabs.find((tab) => tab.id === activeTabId);

  // App.tsx's pane-tree block, carried here unchanged: phase 2d rebuilds the well and owns it.
  const everShown = useRef(new Set<string>());
  // What floats over the tab in front and what is docked beside it are drawn with it (#930).
  const drawn = front ? shownTabs({ tabs, activeTabId, fronts }) : [];
  for (const tab of drawn) everShown.current.add(tab.id);
  const columnViews = useWorkspace((s) => s.columnViews);
  const { floats } = stacked({ tabs, activeTabId, fronts, columnViews });
  // A pane drawn before stays drawn when it goes to a tab nobody has looked at, in a space out of
  // sight: what listens to its shell is the component.
  const everDrawn = useRef(new Set<string>());
  for (const tab of tabs) {
    if (tab.root && listPanes(tab.root).some((id) => everDrawn.current.has(id))) everShown.current.add(tab.id);
  }
  // A closed tab's id is never coming back: pane and tab ids are generated per run.
  for (const id of everShown.current) {
    if (!tabs.some((tab) => tab.id === id)) everShown.current.delete(id);
  }
  everDrawn.current = new Set(
    tabs.flatMap((tab) => (tab.root && everShown.current.has(tab.id) ? listPanes(tab.root) : [])),
  );

  const panes = (
    // Stretch, not centre: centring leaves the divider colour showing as bands above and
    // below each pane.
    // The divider colour is painted inline so a test that walks the stack behind the well can
    // measure it: jsdom applies no stylesheet, and a class here would paint nothing to it.
    <div
      className="tv relative flex min-h-0 min-w-0 flex-1 items-stretch"
      style={{ background: "var(--border)", ...docked(drawn.flatMap((tab) => tab.aside ?? [])) }}
      data-well=""
      // A pane beside another is marked as one in a split is, and a dock's edge measures this box.
      data-split={drawn.length > 1 ? "well" : undefined}
    >
      {searchOpen && <SearchOverlay paneId={activeTab?.activePaneId ?? null} />}
      {!activeTab?.root && (
        <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">
          {/* The chord is the useful half of this sentence, so it is read from the binding
              rather than written here. Unbound, the sentence says where the action still
              is instead of naming a key that does nothing. */}{t("terminal.noPanesOpen")}{" "}<Shortcut action="tab.new" otherwise={t("terminal.newTabInTheCommand")} />{" "}{t("terminal.opensOne")}</div>
      )}
      {/* In the order first shown and not the strip's: an element moved in the document loses its
          focus and its scroll, and docking or floating a pane moves its tab in `tabs`. */}
      {[...everShown.current].map((id) => {
        const tab = tabs.find((one) => one.id === id)!;
        if (!tab.root) return null;
        const { aside } = tab;
        const shown = drawn.includes(tab);
        const active = shown && tab.id === activeTabId;
        // A divider acts on the tab with the keyboard, which another box on screen can have.
        const taking = <A extends unknown[]>(act: (...args: A) => void) =>
          (...args: A) => {
            if (!active) useWorkspace.getState().setActiveTab(tab.id);
            act(...args);
          };
        // The same children in the same places whatever the box is, so putting a pane somewhere
        // else does not mount it again.
        return (
          <div
            key={tab.id}
            {...frame(tab, shown, active, floats.indexOf(tab.id))}
            {...(aside && {
              role: "group",
              "aria-label": t(aside.kind === "float" ? "aside.float" : "aside.dock"),
              "data-aside": aside.kind,
            })}
          >
            {aside?.kind === "dock" ? <DockEdge tab={tab.id} aside={aside} /> : null}
            {aside && tab.activePaneId ? (
              <AsideBar
                kind={aside.kind}
                onDrag={(event) => beginPaneDrag(tab.activePaneId!, event, event.currentTarget, true)}
                onSwitch={() =>
                  void PANE_CHROME.act(tab.activePaneId!, aside.kind === "float" ? "pane.dock.right" : "pane.float")
                }
                onBack={() => putBack(useWorkspace, tab.activePaneId!)}
              />
            ) : null}
            <PaneTree
              node={tab.root}
              // Null for a tab nobody is looking at, and for every tab while another
              // surface is up. `TerminalPane` calls `term.focus()` on the active pane, and
              // a hidden pane taking focus would send what you type in the History search
              // box to a shell.
              activePaneId={active ? tab.activePaneId : null}
              zoomedPaneId={tab.zoomedPaneId}
              shown={shown}
              onFocus={setActivePane}
              onResize={taking(resizeFocusedSplit)}
              onMoveDivider={taking(moveFocusedDivider)}
            />
            {aside?.kind === "float" ? (
              <div
                aria-hidden
                data-testid="aside-corner"
                title={t("aside.resize")}
                className="absolute right-0 bottom-0 z-10 size-3 cursor-nwse-resize"
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  beginBoxResize(tab.id, event, event.currentTarget);
                }}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );

  // The panes and nothing else. A 32px row of key caps sat under them until R3: it
  // carried two chords, and one of them — the inspector's — is already on the status
  // strip as a control that does the thing and names the chord, while the other is in
  // the command palette and in the opt-in `KeyHintBar`, which is this product's own place
  // for what to press. A fact carried twice is furniture, and the design's terminal
  // column is four boxes with no fifth.
  const well = (
    <div
      className="tv flex min-h-0 min-w-0 flex-1 flex-col items-stretch"
      data-testid="terminal-stack"
    >
      {panes}
    </div>
  );

  // The band across the top of the column: the tab strip and nothing else at rest
  // (`design/screens/Main.html`). It carries the one rule between the tabs and the grid.
  //
  // What used to share it went where the brief puts it (spec 048, `seen.md`, "The terminal
  // pass"): the two column chevrons are the palette's "Show Threads" and "Show the dock"
  // rows (each column's chevron is drawn while it is open, to close it), the default agent
  // chip is the composer's (it opens there on its chord), and the
  // inspector is ⌘B and a palette row, with its close control drawn here only while it is
  // open. Background work and the way back from a reveal stay, and each draws nothing
  // until there is something to say.
  // A column's chevron, drawn only while that column is open: the band at rest is the tabs
  // alone, and a control that closes something has to be where the thing can be seen
  // going. Opening is the palette's "Show Threads" and "Show the dock".
  const columnClose = (which: "threads" | "dock") => (
    <Button
      variant="ghost"
      size="icon-xs"
      data-testid={which === "threads" ? "terminal-threads-toggle" : "terminal-dock-toggle"}
      aria-label={which === "threads" ? layout.threadsLabel : layout.dockLabel}
      aria-pressed
      onClick={which === "threads" ? layout.toggleThreads : layout.toggleDock}
    >
      {/* A chevron turned to point where the press sends the column. */}
      <ChevronDown aria-hidden className={which === "threads" ? "rotate-90" : "-rotate-90"} />
    </Button>
  );

  const band = (
    <div
      // Height, ground and rule are `design/tervin/terminal.css`'s; the row itself is here.
      className={`tv flex min-w-0 flex-none items-center ${
        tabBarPosition === "bottom" ? "terminal-band terminal-band-below" : "terminal-band"
      } ${stripHidden ? "terminal-band-bare justify-end" : ""}`}
      data-tauri-drag-region={stripHidden || undefined}
    >
      {layout.threadsOpen && columnClose("threads")}
      {/* A drag handle for the window where the strip is empty: the sidebar's head is the
          other one. */}
      <SpaceNames />
      {!stripHidden && (
        <div className="terminal-band-strip flex min-w-0 flex-[1_1_0] *:w-full *:min-w-0" data-tauri-drag-region>
          {tabsVertical ? null : <TabStrip />}
        </div>
      )}
      {/* In the sidebar's menu while the strip is hidden: a band that came and went with an
          index walk would resize every shell. */}
      {!stripHidden && <BackgroundTasks />}
      <ReturnLink />
      <InspectorToggle keymap={keymap} />
      {layout.dockOpen && columnClose("dock")}
    </div>
  );

  // The strip and the panes in a row, in one order or the other, for the two positions the
  // band above cannot hold. The horizontal pair are drawn by the band itself.
  //
  // One element whichever position is chosen, with the strip in a slot on either side of the
  // well: a wrapper that came and went would remount every pane, and a pane unmounted closes
  // its shell.
  const withTabs = (
    <div className="tv flex min-h-0 min-w-0 flex-1 items-stretch">
      {tabBarPosition === "left" && !stripHidden && <TabStrip />}
      {well}
      {tabBarPosition === "right" && !stripHidden && <TabStrip />}
    </div>
  );

  // The tabs, the well and the composer: the centre column. `minHeight: 0` again at this
  // level: the composer is `flex: none` and the well above it must still be allowed to
  // shrink, which a `min-height: auto` default would refuse the moment a run of output made
  // the panes taller than the window.
  const centre = (
    <div className="tv flex min-h-0 min-w-0 flex-1 flex-col items-stretch">
      {tabBarPosition !== "bottom" && band}
      {withTabs}
      {tabBarPosition === "bottom" && band}
      <Composer />
    </div>
  );

  // Slots rather than a wrapper for the reason given at `withTabs`: showing the explorer, or
  // moving it to the other side, must not cost anybody a running program.
  const middle = (
    // What both columns leave it in the narrowest window, 900 points. Interface size can make
    // the window narrower in CSS pixels than that, and then the columns give way (#977).
    <div className="tv flex min-h-0 min-w-49 flex-1 items-stretch">
      {explorerVisible && explorerSide === "left" && <ExplorerColumn where="terminal" />}
      {centre}
      {explorerVisible && explorerSide !== "left" && <ExplorerColumn where="terminal" />}
    </div>
  );

  // The three columns abut with no gap, each boundary drawn by the rule its neighbour
  // carries (the Threads column's right border and the dock's left border): the design's
  // `grid-template-columns: 280px 1fr` with a ruled edge rather than a space.
  // `terminal-columns` and `terminal-dock` stay as names for what finds these two boxes.
  return (
    <PaneChromeContext.Provider value={PANE_CHROME}>
      <div className="terminal-columns tv flex min-h-0 min-w-0 flex-1 items-stretch gap-0">
        {layout.threadsOpen && (
          <div
            data-testid="terminal-threads"
            className="tv flex min-h-0 min-w-0 border-r"
            style={{ width: layout.threadsWidth }}
          >
            <ThreadsColumn />
          </div>
        )}
        {middle}
        {layout.dockOpen && (
          <div
            data-testid="terminal-dock"
            className="terminal-dock tv flex min-h-0 min-w-0 border-l bg-card"
            style={{ width: layout.dockWidth }}
          >
            <Dock visible={front} />
          </div>
        )}
      </div>
    </PaneChromeContext.Provider>
  );
});
