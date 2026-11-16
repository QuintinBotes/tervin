/**
 * The Terminal's right-hand column: a live preview of the agent graph (spec 010 T070).
 *
 * The graph itself is the Graph surface's, at full width, with its head, its views, its
 * timeline and an inspector. This column keeps what a glance beside a terminal needs: every
 * Thread in the Threads view, on the present, and one control that opens the surface. The
 * flag, the 360px width, the palette rows and the chevron are the column's and are unchanged.
 *
 * **Nothing is derived while the Terminal is not on screen.** The Terminal is never
 * unmounted, so `useFleet` mounted here unconditionally would compute a second graph behind
 * every other surface, the Graph surface included. `visible` is `TerminalSurface`'s own
 * answer to whether it is in front, and while it is false the preview is not mounted at all.
 */

import { Button } from "@/components/ui/button";
import { Shortcut } from "@/components/Shortcut";
import { Graph } from "@/design/tervin/Graph";
import { useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";
import { useFleet } from "../graph/useFleet";

export function Dock({ visible }: { visible: boolean }) {
  return visible ? <Preview /> : null;
}

function Preview() {
  const fleet = useFleet();
  const showGraph = useWorkspace((s) => s.showGraph);

  return (
    <div data-testid="dock" className="tv flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1">
        {fleet.nodes.length === 0 ? (
          <div data-slot="empty" className="p-4 text-sm text-muted-foreground">
            No agents running.{" "}
            <Shortcut action="thread.new" otherwise="New Thread in the command palette" /> starts
            one.
          </div>
        ) : (
          <Graph
            preview
            view="threads"
            nodes={fleet.nodes}
            edges={fleet.edges}
            clusters={fleet.clusters}
            live
            activity={fleet.activity}
          />
        )}
      </div>
      <div className="flex flex-none border-t p-3">
        <Button variant="outline" size="sm" onClick={() => showGraph("agents")}>
          {t("graph.preview.open")}
        </Button>
      </div>
    </div>
  );
}
