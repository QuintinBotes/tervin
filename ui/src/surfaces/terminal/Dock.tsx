/**
 * The dock: the orchestration graph over the timeline that replays it.
 *
 * JSX and nothing else. `useFleet()` decides what is on the graph, what is on the track,
 * and what the dock says where the design draws edges.
 *
 * **The controls are handed to the Graph rather than drawn above it**, which is finding 18
 * of `terminal-columns-change-list.md`. The design draws two ruled bands inside the dock —
 * a 44px head with the panel's name and its Live pill, and a 36px control band under it
 * holding the view switch, Auto-follow and Reset view (`Tervin.dc.html:309-318`) — and the
 * second sits *between* the Graph's head and its canvas, which is inside the component. A
 * free-floating row above the whole panel, which is what this drew, was a control row with
 * no height, no rule and no ground standing on a picture that had all three.
 *
 * What is still absent is the aside's own ground — the design fills it with the well's own
 * colour at half strength under its glass blur (`:308`). That is the element
 * `TerminalSurface.tsx` opens, and it is not this file's.
 */

import { Graph } from "../../design/glow/Graph";
import { Segmented } from "../../design/glow/Segmented";
import { Timeline } from "../../design/glow/Timeline";
import { Toggle } from "../../design/glow/Toggle";
import { useFleet } from "./useFleet";

export function Dock() {
  const fleet = useFleet();

  return (
    <div className="col" data-testid="dock" style={{ minWidth: 0, minHeight: 0 }}>
      <Graph
        view={fleet.view}
        nodes={fleet.nodes}
        edges={fleet.edges}
        clusters={fleet.clusters}
        live={fleet.live}
        activity={fleet.activity}
        onNodeClick={fleet.onNodeClick}
        onResetView={fleet.onResetView}
        // The design's band order, `:314-317`: the view switch, then the word, then the
        // switch it names. The word came second here, which put a control before the label
        // that says what it does.
        controls={
          <>
            <span data-testid="dock-view">
              <Segmented
                options={fleet.viewOptions}
                value={fleet.view}
                onChange={fleet.onView}
                // The band rung. At the form's 36 it was exactly as tall as the band it is
                // now inside, so the row had no air above or below it.
                size="chip"
              />
            </span>
            <span className="meta">{fleet.autoFollowLabel}</span>
            <Toggle
              on={fleet.autoFollow}
              onChange={fleet.onAutoFollow}
              label={fleet.autoFollowLabel}
            />
          </>
        }
      />

      {/* Where the design draws edges. Said out loud rather than left as blank space
          between the circles: a graph with nothing between its nodes reads as a graph
          still loading, and what is true is that no handoff has been reported.

          Inset rather than flush, now that the dock's own padding is gone: the bands above
          are the design's and they run edge to edge, so everything that is not a band
          carries its own. */}
      <span
        className="meta dim"
        data-testid="dock-no-edges"
        style={{ flex: "none", padding: "var(--sp-3) var(--sp-5) 0" }}
      >
        {fleet.noEdges}
      </span>

      {/* The track's own section, `:333`: ruled off the canvas above it and inset 12, which
          is the last of the design's four boxes down this aside. */}
      <div
        className="col"
        style={{
          flex: "none",
          gap: "var(--sp-3)",
          padding: "var(--sp-4) var(--sp-5) var(--sp-5)",
          borderTop: "1px solid var(--tervin-line)",
        }}
      >
        <Timeline
          events={fleet.events}
          position={fleet.position}
          onScrub={fleet.onScrub}
          playing={fleet.playing}
          onPlayPause={fleet.onPlayPause}
          speed={fleet.speed}
          onSpeed={fleet.onSpeed}
          live={fleet.live}
          activity={fleet.activity}
          onLive={fleet.onLive}
          stamp={fleet.stamp}
          ticks={fleet.ticks}
        />
      </div>
    </div>
  );
}
