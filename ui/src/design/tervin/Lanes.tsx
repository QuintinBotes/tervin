/**
 * An arena's lanes, one row each, as the Board's card and Review's verdict bar draw them
 * (spec 031). Presentational: every word comes from `laneViews()` in `surfaces/board`.
 */

import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import type { LaneView } from "@/surfaces/board/lanes";
import { StateGlyph } from "./StateGlyph";
import { t } from "@/lib/strings";

export function LaneRows({ lanes, children }: {
  lanes: LaneView[];
  /** What else a surface says of a lane: its diff, or a press. */
  children?: (lane: LaneView) => ReactNode;
}) {
  return (
    <ul aria-label={t("lanes.arenaLanes")} className="m-0 flex list-none flex-col gap-2 p-0">
      {lanes.map((lane) => (
        <li key={lane.letter} data-testid={`lane-${lane.letter}`} className="flex flex-col gap-0.5 rounded-md border p-2 text-xs">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium">{lane.title}</span>
            <span className="[overflow-wrap:anywhere] text-muted-foreground">{lane.agent}</span>
            {lane.glyph && <StateGlyph state={lane.glyph} className="text-xs" />}
            {lane.picked && <Badge variant="outline">{t("lanes.picked")}</Badge>}
          </span>
          {(lane.cost || lane.port) && (
            <span className="text-muted-foreground tabular-nums">{[lane.cost, lane.port].filter(Boolean).join(" · ")}</span>
          )}
          {lane.note && <span className="[overflow-wrap:anywhere] text-muted-foreground">{lane.note}</span>}
          {children?.(lane)}
        </li>
      ))}
    </ul>
  );
}
