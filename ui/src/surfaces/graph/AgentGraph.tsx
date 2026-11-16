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

import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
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

      {/* The inspector, at the canvas foot and in place (spec 010 T022). Escape is taken only
          while focus is inside it, so an unhandled key still goes where it went before. */}
      {fleet.inspector && (
        <Card
          data-slot="graph-inspector"
          size="sm"
          role="region"
          aria-label={fleet.inspectorLabel}
          className="mx-3 mt-2 flex-none"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            fleet.onCloseInspector();
          }}
        >
          <CardHeader>
            <CardTitle>{fleet.inspector.title}</CardTitle>
            <CardAction>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={fleet.closeLabel}
                title={fleet.closeLabel}
                onClick={fleet.onCloseInspector}
              >
                <X aria-hidden />
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
              {fleet.inspector.rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className={cn(row.absent && "text-muted-foreground")}>{row.value}</dd>
                </div>
              ))}
            </dl>
            <Button variant="outline" size="sm" className="mt-3" onClick={fleet.onOpen}>
              {fleet.openLabel}
            </Button>
          </CardContent>
        </Card>
      )}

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
