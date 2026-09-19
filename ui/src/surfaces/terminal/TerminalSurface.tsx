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
 * **Three properties this stack and every ancestor of it may never grow.** No `filter`, no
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
 * *is* the surface rather than a rectangle placed on a page; and `themes.ts` and
 * `glow.css` both state that blur over a flat background is invisible, which is what sits
 * behind this stack. A pass per frame that shows nothing is decoration claiming a
 * material. `docs/ARCHITECTURE.md` carries the whole argument.
 */

import { useRef } from "react";
import { ExplorerColumn, TabStrip } from "../../App";
import { PaneTree } from "../../components/PaneTree";
import { SearchOverlay } from "../../components/SearchOverlay";
import { Shortcut } from "../../components/Shortcut";
import { StatusBar } from "../../shell/StatusBar";
import { useWorkspace } from "../../lib/store";
import { Button } from "../../design/glow/Button";
import { IconChevron } from "../../design/glow/icons";
import { Composer } from "./Composer";
import { Dock } from "./Dock";
import { ThreadsColumn } from "./ThreadsColumn";
import { useTerminalSurface } from "./useTerminalSurface";

export function TerminalSurface({ visible }: { visible: boolean }) {
  const s = useWorkspace();
  const layout = useTerminalSurface();
  const { tabBarPosition, explorerVisible, explorerSide } = s.appearance;
  const tabsVertical = tabBarPosition === "left" || tabBarPosition === "right";
  const activeTab = s.tabs.find((tab) => tab.id === s.activeTabId);

  // App.tsx's pane-tree block, carried here unchanged: phase 2d rebuilds the well and owns it.
  const everShown = useRef(new Set<string>());
  if (visible && s.activeTabId) everShown.current.add(s.activeTabId);
  // A closed tab's id is never coming back: pane and tab ids are generated per run.
  for (const id of everShown.current) {
    if (!s.tabs.some((tab) => tab.id === id)) everShown.current.delete(id);
  }

  const panes = (
    <div
      className="grow"
      style={{
        display: "flex",
        // Stretch, not centre: centring leaves the divider colour showing as bands above
        // and below each pane.
        alignItems: "stretch",
        minHeight: 0,
        minWidth: 0,
        background: "var(--tervin-line)",
        position: "relative",
      }}
    >
      {s.searchOpen && <SearchOverlay paneId={activeTab?.activePaneId ?? null} />}
      {!activeTab?.root && (
        <div className="empty">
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
        const shown = visible && tab.id === s.activeTabId;
        return (
          <div
            key={tab.id}
            style={{ display: shown ? "flex" : "none", flex: 1, minWidth: 0, minHeight: 0 }}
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
      className="col grow"
      data-testid="terminal-stack"
      style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}
    >
      {panes}
    </div>
  );

  // One layout for all four tab positions: the strip and the panes go in a row or a
  // column, in one order or the other. A branch per side would drift out of step.
  const withTabs = (
    <div
      className={tabsVertical ? "row grow" : "col grow"}
      style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}
    >
      {tabBarPosition === "top" || tabBarPosition === "left" ? (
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

  // The tabs, the well, the composer and the line of facts under them: the centre column,
  // which is what the status bar belongs to rather than the window.
  //
  // Inside this wrapper and not beside the explorer, because the explorer is a column
  // standing between the window edge and the well and the bar describes the pane, not the
  // tree beside it. `minHeight: 0` again at this level: the bar and the composer are
  // `flex: none` and the well above them must still be allowed to shrink, which a
  // `min-height: auto` default would refuse the moment a run of output made the panes
  // taller than the window.
  const centre = (
    <div className="col grow" style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}>
      {withTabs}
      <Composer />
      <StatusBar />
    </div>
  );

  const middle = !explorerVisible ? (
    centre
  ) : (
    <div className="row grow" style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}>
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

  return (
    <div className="row grow" style={{ minWidth: 0, minHeight: 0, alignItems: "stretch" }}>
      {layout.threadsOpen && (
        <div
          data-testid="terminal-threads"
          style={{
            width: layout.threadsWidth,
            flex: "none",
            minHeight: 0,
            display: "flex",
            borderRight: "1px solid var(--tervin-line)",
          }}
        >
          <ThreadsColumn />
        </div>
      )}
      {/* The collapse control lives on the edge rather than inside the column, so it is
          the one thing still on screen once the column is gone. A control that vanishes
          with what it hides is a control nothing can bring back. */}
      <div className="col" style={{ flex: "none", justifyContent: "flex-start" }}>
        <Button
          variant="ghost"
          size="band"
          testId="terminal-threads-toggle"
          label={layout.threadsLabel}
          pressed={layout.threadsOpen}
          onClick={layout.toggleThreads}
        >
          {/* The library's own chevron, turned to point where the press sends the
              column. A typed guillemet would be a second glyph inside the interface face
              with nothing saying which typeface draws it. */}
          <IconChevron
            style={{ transform: layout.threadsOpen ? "rotate(90deg)" : "rotate(-90deg)" }}
          />
        </Button>
      </div>
      {middle}
      <div className="col" style={{ flex: "none", justifyContent: "flex-start" }}>
        <Button
          variant="ghost"
          size="band"
          testId="terminal-dock-toggle"
          label={layout.dockLabel}
          pressed={layout.dockOpen}
          onClick={layout.toggleDock}
        >
          <IconChevron
            style={{ transform: layout.dockOpen ? "rotate(-90deg)" : "rotate(90deg)" }}
          />
        </Button>
      </div>
      {layout.dockOpen && (
        <div
          data-testid="terminal-dock"
          className="terminal-dock"
          style={{ width: layout.dockWidth }}
        >
          <Dock />
        </div>
      )}
    </div>
  );
}
