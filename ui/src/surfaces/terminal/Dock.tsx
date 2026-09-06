/**
 * The dock: the orchestration graph over the timeline that replays it.
 *
 * JSX and nothing else. `useFleet()` decides what is on the graph, what is on the track,
 * and what the dock says where the design draws edges.
 *
 * The Graph draws its own head with the Live pill and Reset view inside it, so what this
 * adds above is the pair that belongs to the dock rather than to the picture: Auto-follow,
 * which is the same fact as the track's Live, and the Threads or Roles choice.
 */

import { Graph } from "../../design/glow/Graph";
import { Segmented } from "../../design/glow/Segmented";
import { Timeline } from "../../design/glow/Timeline";
import { Toggle } from "../../design/glow/Toggle";
import { useFleet } from "./useFleet";

export function Dock() {
  const fleet = useFleet();

  return (
    <div
      className="col"
      data-testid="dock"
      style={{ minWidth: 0, minHeight: 0, gap: "var(--sp-4)", padding: "var(--sp-4)" }}
    >
      <div className="row" style={{ gap: "var(--dc-3)", alignItems: "center", flexWrap: "wrap" }}>
        <span className="row" style={{ gap: "var(--dc-2)", alignItems: "center" }}>
          <Toggle
            on={fleet.autoFollow}
            onChange={fleet.onAutoFollow}
            label={fleet.autoFollowLabel}
          />
          <span className="meta">{fleet.autoFollowLabel}</span>
        </span>
        <span data-testid="dock-view">
          <Segmented options={fleet.viewOptions} value={fleet.view} onChange={fleet.onView} />
        </span>
      </div>

      <Graph
        view={fleet.view}
        nodes={fleet.nodes}
        edges={fleet.edges}
        clusters={fleet.clusters}
        live={fleet.live}
        activity={fleet.activity}
        onNodeClick={fleet.onNodeClick}
        onResetView={fleet.onResetView}
      />

      {/* Where the design draws edges. Said out loud rather than left as blank space
          between the circles: a graph with nothing between its nodes reads as a graph
          still loading, and what is true is that no handoff has been reported. */}
      <span className="meta dim" data-testid="dock-no-edges">
        {fleet.noEdges}
      </span>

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
  );
}
