/**
 * Graph: the agents as a picture, at full width, over the timeline that replays them (spec
 * 010 T069, the owner's placement decision of 2026-11-16), and the project's code as a map
 * (spec 053 T009).
 *
 * A place under More, lazy like the others. The Terminal's right-hand column is its preview
 * and draws from the same `useFleet`; this is where the whole of the picture is.
 *
 * **The playhead is the surface's.** `useFleet` is called once here and its answer handed to
 * the track at the foot under both views, so the position outlives a change of view and the
 * Code view reads the same moment the Agents view does. Leaving the surface unmounts it, so
 * coming back opens on the present.
 *
 * **Two views, and one list of them.** `GRAPH_VIEWS` is what the header's switch draws; the
 * store's `graphView` says which is showing, because the palette's rows open one of them.
 */

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CodeMap } from "@/design/tervin/CodeMap";
import { PageHeader } from "@/design/tervin/PageHeader";
import { Timeline } from "@/design/tervin/Timeline";
import { useWorkspace, type GraphSurfaceView } from "@/lib/store";
import { t } from "@/lib/strings";
import { AgentGraph } from "./AgentGraph";
import { useCodeMap } from "./useCodeMap";
import { useFleet } from "./useFleet";

/** The surface's views, in the order the switch draws them. */
export const GRAPH_VIEWS: readonly GraphSurfaceView[] = ["agents", "code"];

export function GraphSurface() {
  const fleet = useFleet();
  const view = useWorkspace((s) => s.graphView);
  const showGraph = useWorkspace((s) => s.showGraph);

  return (
    <div
      data-testid="graph-surface"
      className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <PageHeader title={t("graph.graph")}>
        <ToggleGroup
          aria-label={t("graph.views.label")}
          value={[view]}
          onValueChange={(next) => {
            // A press on the chosen one would empty the group; a choice of one stays chosen.
            const picked = next[0] as GraphSurfaceView | undefined;
            if (picked !== undefined && picked !== view) showGraph(picked);
          }}
          spacing={0}
          className="rounded-lg border bg-muted p-0.5"
        >
          {GRAPH_VIEWS.map((id) => (
            <ToggleGroupItem
              key={id}
              value={id}
              size="sm"
              className="rounded-md px-3 text-xs data-[pressed]:bg-background data-[pressed]:text-foreground"
            >
              {t(`graph.views.${id}`)}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PageHeader>
      <div data-testid="graph-body" className="flex min-h-0 min-w-0 flex-1 flex-col">
        {view === "code" ? <CodeView cut={fleet.cut} /> : <AgentGraph fleet={fleet} />}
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
            readout={fleet.readout}
            stampTitle={fleet.stampTitle}
            gap={fleet.gap}
            ticks={fleet.ticks}
            ends={fleet.ends}
          />
        </div>
      </div>
    </div>
  );
}

/** Its own component so the root listing is asked for only while the Code view is drawn. */
function CodeView({ cut }: { cut: number | null }) {
  // The present is every event recorded so far.
  return <CodeMap view={useCodeMap(cut ?? Infinity)} />;
}
