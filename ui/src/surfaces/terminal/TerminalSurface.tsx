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

import { useRef } from "react";
import { ExplorerColumn, runAction, TabStrip } from "../../App";
import { PaneTree } from "../../components/PaneTree";
import { PaneChromeContext, type PaneChrome } from "../../components/panechrome";
import { SearchOverlay } from "../../components/SearchOverlay";
import { Shortcut } from "../../components/Shortcut";
import { BackgroundTasks, InspectorToggle, Readouts, ReturnLink } from "./Readouts";
import { DefaultAgentChip } from "./DefaultAgentChip";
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
};

export function TerminalSurface(props: TerminalSurfaceProps) {
  const front = isInFront(props);
  const s = useWorkspace();
  const layout = useTerminalSurface();
  const keymap = useKeymap();
  const { tabBarPosition, explorerVisible, explorerSide } = s.appearance;
  const tabsVertical = tabBarPosition === "left" || tabBarPosition === "right";
  const activeTab = s.tabs.find((tab) => tab.id === s.activeTabId);

  // App.tsx's pane-tree block, carried here unchanged: phase 2d rebuilds the well and owns it.
  const everShown = useRef(new Set<string>());
  if (front && s.activeTabId) everShown.current.add(s.activeTabId);
  // A closed tab's id is never coming back: pane and tab ids are generated per run.
  for (const id of everShown.current) {
    if (!s.tabs.some((tab) => tab.id === id)) everShown.current.delete(id);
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
      {s.searchOpen && <SearchOverlay paneId={activeTab?.activePaneId ?? null} />}
      {!activeTab?.root && (
        <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">
          {/* The chord is the useful half of this sentence, so it is read from the binding
              rather than written here. Unbound, the sentence says where the action still
              is instead of naming a key that does nothing. */}
          No panes open.{" "}
          <Shortcut action="pane.new" otherwise="New pane in the command palette" /> opens
          one.
        </div>
      )}
      {s.tabs.map((tab) => {
        if (!tab.root || !everShown.current.has(tab.id)) return null;
        const shown = front && tab.id === s.activeTabId;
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
              onFocus={s.setActivePane}
              onResize={s.resizeFocusedSplit}
              onMoveDivider={s.moveFocusedDivider}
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

  // The two column-collapse chevrons, which are Tervin's and not the design's.
  //
  // **They used to be two full-height columns either side of the well, and that is what
  // the well's gutter was.** Photographed at 1440x900 the centre column ran 358 to 1066
  // and the panes ran 408 to 1016: 34px of control and two 8px `.row` gaps on each side,
  // with the well floating in the middle of what it was supposed to be. The design's well
  // *is* its column, so the space has to come from somewhere that is not the well, and the
  // band across the top is the one horizontal rung in this column that the terminal does
  // not own.
  //
  // Not an absolute overlay, which was the other reading of "overlay the well's edge": at
  // the top the well's edge is the tab strip, and a 34px control laid over its leading end
  // buries the first tab's glyph and name. Reserving the two ends of the band costs the
  // strip 68px of a 708px row and costs the well nothing.
  const threadsToggle = (
    <Button
      variant="ghost"
      size="icon-xs"
      data-testid="terminal-threads-toggle"
      aria-label={layout.threadsLabel}
      aria-pressed={layout.threadsOpen}
      onClick={layout.toggleThreads}
    >
      {/* A chevron turned to point where the press sends the column. A typed guillemet
          would be a second glyph inside the interface face with nothing saying which
          typeface draws it. */}
      <ChevronDown
        aria-hidden
        className={layout.threadsOpen ? "rotate-90" : "-rotate-90"}
      />
    </Button>
  );

  const dockToggle = (
    <Button
      variant="ghost"
      size="icon-xs"
      data-testid="terminal-dock-toggle"
      aria-label={layout.dockLabel}
      aria-pressed={layout.dockOpen}
      onClick={layout.toggleDock}
    >
      <ChevronDown aria-hidden className={layout.dockOpen ? "-rotate-90" : "rotate-90"} />
    </Button>
  );

  // The band across the top of the column: a chevron at each end and, where the tab strip
  // is horizontal, the strip between them.
  //
  // It carries the rule the well used to draw for itself. `Tervin.dc.html:200` puts
  // a 1px `--bd` rule along the bottom of the strip's own band and gives the section
  // below it no edge at all, which is the same arrangement read from the other side: one
  // line between the tabs and the grid, drawn once, by the thing above it.
  //
  // **The two vertical strip positions pay for this with a band of their own**, because a
  // column of tabs has no horizontal rung for the chevrons to ride. That is a fifth box in
  // a layout R3 cut one out of, and the difference is what it carries: R3's row held two
  // chords that the status strip and the palette already held, and this one holds the only
  // controls that reopen a closed column. The default — tabs on top — gains nothing.
  const band = (
    <div
      // Height, ground and rule are `design/tervin/terminal.css`'s; the row itself is here.
      className={`tv flex min-w-0 flex-none items-center ${
        tabBarPosition === "bottom" ? "terminal-band terminal-band-below" : "terminal-band"
      }`}
    >
      {threadsToggle}
      {/* A drag handle for the window where the strip is empty: the sidebar's head is the
          other one, and the top bar that used to carry it is gone. */}
      <div className="terminal-band-strip flex min-w-0 flex-[1_1_0] *:w-full *:min-w-0" data-tauri-drag-region>
        {tabsVertical ? null : <TabStrip />}
      </div>
      {/* The status bar's three things that are not about one pane, at the band's right end
          since phase 3 removed the bar: background work, the way back from a reveal, and the
          inspector. What a launch would use stays here until Agents' "Start agent" opens the
          same menu (phase 4); the branch moved into each pane's header. */}
      <BackgroundTasks />
      <ReturnLink />
      <InspectorToggle keymap={keymap} />
      <DefaultAgentChip keymap={keymap} />
      {dockToggle}
    </div>
  );

  // The strip and the panes in a row, in one order or the other, for the two positions the
  // band above cannot hold. The horizontal pair are drawn by the band itself.
  const withTabs = !tabsVertical ? (
    well
  ) : (
    <div className="tv flex min-h-0 min-w-0 flex-1 items-stretch">
      {tabBarPosition === "left" ? (
        <>
          <TabStrip />
          {well}
        </>
      ) : (
        <>
          {well}
          <TabStrip />
        </>
      )}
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

  const middle = !explorerVisible ? (
    centre
  ) : (
    <div className="tv flex min-h-0 min-w-0 flex-1 items-stretch">
      {explorerSide === "left" ? (
        <>
          <ExplorerColumn where="terminal" />
          {centre}
        </>
      ) : (
        <>
          {centre}
          <ExplorerColumn where="terminal" />
        </>
      )}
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
            className="tv flex min-h-0 flex-none border-r"
            style={{ width: layout.threadsWidth }}
          >
            <ThreadsColumn />
          </div>
        )}
        {/* The collapse controls are in the band at the top of the centre column, not in a
            column of their own beside the well — see the note on `band` above. They are
            still outside the columns they close, which is the half that matters: a control
            that vanishes with what it hides is a control nothing can bring back. */}
        {middle}
        {layout.dockOpen && (
          <div
            data-testid="terminal-dock"
            className="terminal-dock tv flex min-h-0 flex-none border-l bg-card"
            style={{ width: layout.dockWidth }}
          >
            <Dock />
          </div>
        )}
      </div>
    </PaneChromeContext.Provider>
  );
}
