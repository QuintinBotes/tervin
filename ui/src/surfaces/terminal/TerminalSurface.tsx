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

import { memo, useEffect, useRef } from "react";
import { ExplorerColumn, runAction, TabStrip } from "../../App";
import { beginPaneDrag, PaneTree } from "../../components/PaneTree";
import { followPointer } from "../../lib/focusfollows";
import { PaneChromeContext, type PaneChrome } from "../../components/panechrome";
import { SearchOverlay } from "../../components/SearchOverlay";
import { Shortcut } from "../../components/Shortcut";
import { BackgroundTasks, InspectorToggle, Readouts, ReturnLink } from "./Readouts";
import { useKeymap, useWorkspace } from "../../lib/store";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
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

/**
 * Memoised, and every field read through its own selector, because this draws every pane.
 * `App` subscribes to the whole store and re-renders on any change to it; a Thread streaming
 * for hours changes it several times a second, and without both of these each event ran
 * every `TerminalPane`'s render (`one_agent_event_renders_no_pane`).
 */
export const TerminalSurface = memo(function TerminalSurface(props: TerminalSurfaceProps) {
  const front = isInFront(props);
  const tabBarPosition = useWorkspace((s) => s.appearance.tabBarPosition);
  const stripHidden = useWorkspace((s) => s.appearance.tabStripHidden);
  const explorerVisible = useWorkspace((s) => s.appearance.explorerVisible);
  const explorerSide = useWorkspace((s) => s.appearance.explorerSide);
  const tabs = useWorkspace((s) => s.tabs);
  const activeTabId = useWorkspace((s) => s.activeTabId);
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
  if (front && activeTabId) everShown.current.add(activeTabId);
  // A closed tab's id is never coming back: pane and tab ids are generated per run.
  for (const id of everShown.current) {
    if (!tabs.some((tab) => tab.id === id)) everShown.current.delete(id);
  }

  const panes = (
    // Stretch, not centre: centring leaves the divider colour showing as bands above and
    // below each pane.
    // The divider colour is painted inline so a test that walks the stack behind the well can
    // measure it: jsdom applies no stylesheet, and a class here would paint nothing to it.
    <div
      className="tv relative flex min-h-0 min-w-0 flex-1 items-stretch"
      style={{ background: "var(--border)" }}
    >
      {searchOpen && <SearchOverlay paneId={activeTab?.activePaneId ?? null} />}
      {!activeTab?.root && (
        <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">
          {/* The chord is the useful half of this sentence, so it is read from the binding
              rather than written here. Unbound, the sentence says where the action still
              is instead of naming a key that does nothing. */}
          No panes open.{" "}
          <Shortcut action="tab.new" otherwise="New tab in the command palette" /> opens
          one.
        </div>
      )}
      {tabs.map((tab) => {
        if (!tab.root || !everShown.current.has(tab.id)) return null;
        const shown = front && tab.id === activeTabId;
        return (
          <div
            key={tab.id}
            className={`min-h-0 min-w-0 flex-1 ${shown ? "flex" : "hidden"}`}
          >
            <PaneTree
              node={tab.root}
              // Null for a tab nobody is looking at, and for every tab while another
              // surface is up. `TerminalPane` calls `term.focus()` on the active pane, and
              // a hidden pane taking focus would send what you type in the History search
              // box to a shell.
              activePaneId={shown ? tab.activePaneId : null}
              zoomedPaneId={tab.zoomedPaneId}
              shown={shown}
              onFocus={setActivePane}
              onResize={resizeFocusedSplit}
              onMoveDivider={moveFocusedDivider}
            />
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
