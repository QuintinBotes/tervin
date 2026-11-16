/**
 * The Graph surface's Agents view: the dock's graph, moved unchanged to full width (spec
 * 010 T069). T018 replaces its head with the design's.
 *
 * JSX and nothing else. `useFleet()` decides what is on the graph and what the view says
 * where the design draws edges, and it is called once by `GraphSurface`, which hands the same
 * answer to this view and to the timeline at the surface's foot.
 *
 * **The controls are handed to the Graph rather than drawn above it**, which is finding 18
 * of `terminal-columns-change-list.md`. The design draws two ruled bands inside the panel —
 * a 44px head with the panel's name and its Live pill, and a 36px control band under it
 * holding the view switch, Auto-follow and Reset view (`Tervin.dc.html:309-318`) — and the
 * second sits *between* the Graph's head and its canvas, which is inside the component.
 *
 * A fragment, so the graph and the sentence under it stand in the surface's own box beside
 * the track, as they stood in the dock's.
 */

import { Graph } from "@/design/tervin/Graph";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { useFleet } from "./useFleet";

export function AgentGraph({ fleet }: { fleet: ReturnType<typeof useFleet> }) {
  return (
    <>
      <Graph
        view={fleet.view}
        nodes={fleet.nodes}
        edges={fleet.edges}
        clusters={fleet.clusters}
        live={fleet.live}
        activity={fleet.activity}
        onNodeClick={fleet.onNodeClick}
        onResetView={fleet.onResetView}
        // The design's band order: the view switch, then the word, then the switch it
        // names. A control before the label that says what it does is a switch with no name
        // ahead of it for a reader tabbing through.
        controls={
          <>
            <span data-testid="dock-view">
              <ToggleGroup
                aria-label="Graph view"
                value={[fleet.view]}
                onValueChange={(next) => {
                  // A press on the chosen one would empty the group; a choice of one stays chosen.
                  const picked = next[0];
                  if (picked !== undefined && picked !== fleet.view) fleet.onView(picked);
                }}
                spacing={0}
                className="rounded-lg border bg-muted p-0.5"
              >
                {fleet.viewOptions.map((option) => (
                  <ToggleGroupItem
                    key={option.id}
                    value={option.id}
                    size="sm"
                    className="rounded-md px-3 text-xs data-[pressed]:bg-background data-[pressed]:text-foreground"
                  >
                    {option.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </span>
            <span className="text-xs text-muted-foreground">{fleet.autoFollowLabel}</span>
            <Switch
              size="sm"
              checked={fleet.autoFollow}
              onCheckedChange={fleet.onAutoFollow}
              aria-label={fleet.autoFollowLabel}
            />
          </>
        }
      />

      {/* Where the design draws edges. Said out loud rather than left as blank space
          between the circles: a graph with nothing between its nodes reads as a graph
          still loading, and what is true is that no handoff has been reported.

          Inset rather than flush: the bands above are ruled edge to edge, so everything
          that is not a band carries its own inset. */}
      <span data-testid="dock-no-edges" className="flex-none px-3 pt-2 text-xs text-muted-foreground">
        {fleet.noEdges}
      </span>
    </>
  );
}
