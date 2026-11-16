/**
 * The Graph surface's Agents view: the head, the picture, and the sentence where its edges
 * would be (spec 010 T069, T018).
 *
 * JSX and nothing else. `useFleet()` decides what is on the graph and what the view says,
 * and it is called once by `GraphSurface`, which hands the same answer to this view and to
 * the timeline at the surface's foot.
 *
 * **The head is the view switch, the live dot and Reset, and nothing else.** The dock drew a
 * heading, a Live pill and a ruled band with Auto-follow in it; the surface's `PageHeader`
 * names the place, the track's Live is the one control for the playhead, and a surface is
 * left from the sidebar, so none of the four came with it.
 *
 * A fragment, so the head, the graph and the sentence under it stand in the surface's own box
 * beside the track.
 */

import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Graph } from "@/design/tervin/Graph";
import { LivePill } from "@/design/tervin/LivePill";
import type { useFleet } from "./useFleet";

export function AgentGraph({ fleet }: { fleet: ReturnType<typeof useFleet> }) {
  return (
    <>
      <div data-slot="graph-head" className="flex h-11 flex-none items-center gap-3 border-b px-3">
        <span data-testid="dock-view">
          <ToggleGroup
            aria-label={fleet.viewLabel}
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
                title={option.tip}
                size="sm"
                className="rounded-md px-3 text-xs data-[pressed]:bg-background data-[pressed]:text-foreground"
              >
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </span>
        {/* Drawn only while something is in flight and the playhead is on the present: a
            word with its dot, because the dot alone would be a colour saying a state. */}
        {fleet.live && fleet.activity && <LivePill label="Live" active />}
        <Button
          variant="ghost"
          size="icon-xs"
          className="ml-auto"
          aria-label={fleet.resetLabel}
          title={fleet.resetTitle}
          onClick={fleet.onResetView}
        >
          <RotateCcw aria-hidden />
        </Button>
      </div>

      <Graph
        view={fleet.view}
        nodes={fleet.nodes}
        edges={fleet.edges}
        clusters={fleet.clusters}
        onNodeClick={fleet.onNodeClick}
        resetKey={fleet.resetKey}
        onZoom={fleet.onZoom}
      />

      {/* Where the design draws edges. Said out loud rather than left as blank space
          between the circles: a graph with nothing between its nodes reads as a graph
          still loading, and what is true is that no handoff has been reported.

          Inset rather than flush: the head above is ruled edge to edge, so everything
          that is not a band carries its own inset. */}
      <span data-testid="dock-no-edges" className="flex-none px-3 pt-2 text-xs text-muted-foreground">
        {fleet.noEdges}
      </span>
    </>
  );
}
