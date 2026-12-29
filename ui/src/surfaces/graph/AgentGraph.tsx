/**
 * The Graph surface's Agents view: the head, the picture, and the inspector under it (spec 010
 * T069, T018, T022). "No handoffs recorded" stood under the picture until T031 made it the
 * inspector's Handoffs row, about the one Thread it is open on.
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
 * A fragment, so the head, the graph and the inspector under it stand in the surface's own box
 * beside the track.
 */

import { AlarmClock, ChevronDown, Gauge, Hand, Hourglass, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Graph } from "@/design/tervin/Graph";
import { LivePill } from "@/design/tervin/LivePill";
import { ROLE_ICONS } from "@/design/tervin/roles";
import type { GraphNodeFlag } from "@/design/tervin/graph-layout";
import type { useFleet } from "./useFleet";
import { t } from "@/lib/strings";

/**
 * Each flag's glyph (spec 010 T036, T067): a shape beside the sentence, since the theme has no
 * amber to tell them apart by. The sentence is the statement; the glyph is hidden from a reader.
 */
const FLAG_GLYPH: Record<GraphNodeFlag, typeof Hourglass> = {
  stalled: Hourglass,
  bottleneck: Gauge,
  deadline: AlarmClock,
  waiting: Hand,
};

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
        {fleet.live && fleet.activity && <LivePill label={t("agentGraph.live")} active />}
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

      {/* The flag row (T036): absent with nothing flagged, so nothing holds its place and the
          canvas does not move; collapsed until pressed. A stock Button with `aria-expanded`,
          since no collapsible is vendored and one row does not need one. */}
      {fleet.alerts.length > 0 && (
        <div data-slot="graph-alerts" className="flex flex-none flex-col border-b px-3 py-1">
          <Button
            variant="ghost"
            size="sm"
            className="self-start"
            aria-expanded={fleet.alertsOpen}
            onClick={fleet.onAlerts}
          >
            <ChevronDown aria-hidden className={cn("transition-transform duration-150", fleet.alertsOpen && "rotate-180")} />
            {fleet.alertsLabel}
          </Button>
          {fleet.alertsOpen && (
            <ul className="flex flex-col pb-1">
              {fleet.alerts.map((alert) => {
                const Glyph = FLAG_GLYPH[alert.flag];
                return (
                  <li key={alert.id}>
                    {/* Pressing one opens the inspector on its node. Only a deadline is in the
                        destructive ink: its request is about to be answered without anyone. */}
                    <Button
                      data-slot="graph-alert"
                      data-flag={alert.flag}
                      variant="ghost"
                      size="sm"
                      className={cn(
                        "h-auto min-h-8 w-full justify-start py-1 text-left font-normal whitespace-normal",
                        alert.flag === "deadline" && "text-destructive",
                      )}
                      onClick={() => fleet.onAlert(alert.id)}
                    >
                      <Glyph aria-hidden />
                      {alert.text}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* The legend, the view's note and its filter, in one row under the flag row (T037, the
          owner's default for T001): legend left, filter right, at the stock control height. A
          role is told apart here by its glyph and its name. */}
      <div data-slot="graph-legend" className="flex min-w-0 flex-none items-center gap-3 border-b px-3 py-1">
        {fleet.legend.length > 0 && (
          <ul aria-label={fleet.legendLabel} className="flex flex-none items-center gap-3 text-xs">
            {fleet.legend.map((role) => (
              <li key={role.id} data-slot="graph-legend-role" className="flex items-center gap-1">
                {role.glyph && (
                  <svg
                    data-role={role.glyph}
                    aria-hidden
                    viewBox="0 0 24 24"
                    className="size-3 fill-none stroke-current [stroke-width:2] [stroke-linecap:round] [stroke-linejoin:round]"
                  >
                    <path d={ROLE_ICONS[role.glyph]} />
                  </svg>
                )}
                {role.name}
              </li>
            ))}
          </ul>
        )}
        <p data-slot="graph-note" className="min-w-0 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground">
          {fleet.note}
        </p>
        <Toggle
          data-slot="graph-filter"
          size="sm"
          className="ml-auto flex-none text-xs"
          pressed={fleet.filtered}
          onPressedChange={fleet.onFilter}
          title={fleet.filterTip}
        >
          {fleet.filterLabel}
        </Toggle>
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
                  <dd className={cn(row.absent && "text-muted-foreground", row.colour && "flex items-center gap-1.5")}>
                    {row.colour && (
                      <span
                        data-slot="graph-inspector-swatch"
                        aria-hidden
                        className="size-2.5 flex-none rounded-full"
                        style={{ backgroundColor: row.colour }}
                      />
                    )}
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-3 flex gap-2">
              {fleet.actions.map((action) => (
                <Button key={action.label} variant="outline" size="sm" onClick={action.onSelect}>
                  {action.label}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

    </>
  );
}
