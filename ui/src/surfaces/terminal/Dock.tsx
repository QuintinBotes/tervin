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

import { Graph } from "@/design/tervin/Graph";
import { Timeline } from "@/design/tervin/Timeline";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useFleet } from "./useFleet";

export function Dock() {
  const fleet = useFleet();

  return (
    <div data-testid="dock" className="tv flex min-h-0 min-w-0 flex-col">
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
        />
      </div>
    </div>
  );
}
