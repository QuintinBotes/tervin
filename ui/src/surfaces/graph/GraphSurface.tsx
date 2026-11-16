/**
 * Graph: the agents as a picture, at full width, over the timeline that replays them (spec
 * 010 T069, the owner's placement decision of 2026-11-16).
 *
 * A place under More, lazy like the others. The Terminal's right-hand column is its preview
 * and draws from the same `useFleet`; this is where the whole of the picture is.
 *
 * **The playhead is the surface's.** `useFleet` is called once here and its answer handed to
 * the view and to the track at the foot, so the position outlives a change of view and spec
 * 053's Code view, when it lands beside Agents, reads the same moment. Leaving the surface
 * unmounts it, so coming back opens on the present.
 *
 * **One view, so no switch.** The header carries the surface's name and nothing to press
 * until spec 053 T009 adds Code: a switch with one choice in it is a control that changes
 * nothing.
 */

import { PageHeader } from "@/design/tervin/PageHeader";
import { Timeline } from "@/design/tervin/Timeline";
import { AgentGraph } from "./AgentGraph";
import { useFleet } from "./useFleet";

export function GraphSurface() {
  const fleet = useFleet();

  return (
    <div
      data-testid="graph-surface"
      className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <PageHeader title="Graph" />
      <div data-testid="graph-body" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <AgentGraph fleet={fleet} />
        {/* The track's own section: ruled off the canvas above it and inset inside the rule. */}
        <div data-slot="dock-track" className="flex flex-none flex-col gap-2 border-t px-3 pt-3 pb-3">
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
            ends={fleet.ends}
          />
        </div>
      </div>
    </div>
  );
}
