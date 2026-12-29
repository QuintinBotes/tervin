import { Fragment, type ReactNode } from "react";
import { CircleAlert, CircleX, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { PathLabel } from "../../lib/pathlabel";
import { Empty } from "../../design/tervin/Empty";
import { DiagnosticsFrame } from "../../design/tervin/Diagnostics";
import { FilterChip } from "../../design/tervin/History";
import { useDebug } from "./useDebug";
import { useKnowledge } from "./useKnowledge";
import { useRequests } from "./useRequests";
import { useTextSearch } from "./useTextSearch";
import { useStatus } from "./useStatus";

/**
 * Diagnostics (spec 048, T081). The page, the header, the status cards and the notes are drawn by
 * `design/tervin/Diagnostics.tsx`, which Tailwind reads. The event log and the diagnostics
 * dock below them are drawn here, and the empty states `components/empty.dom.test.tsx`
 * reads stay in this file.
 */

/** A severity as a glyph and its word, so no state is told by colour alone. */
const SEVERITY_MARKS: Record<string, { icon: LucideIcon; ink: string }> = {
  error: { icon: CircleX, ink: "text-destructive" },
  warning: { icon: TriangleAlert, ink: "text-foreground" },
  info: { icon: Info, ink: "text-muted-foreground" },
  hint: { icon: CircleAlert, ink: "text-muted-foreground" },
};

/** A recorded severity: never live, so it carries no motion whatever its state. */
function SeverityMark({ word, state }: { word: string; state: string }) {
  const { icon: Icon, ink } = SEVERITY_MARKS[word] ?? SEVERITY_MARKS.info!;
  return (
    <Badge variant="outline" data-testid="debug-severity" data-state={state} className={ink}>
      <Icon aria-hidden />
      {word}
    </Badge>
  );
}

/** The glyph alone, for a button whose own label already says the word. */
function SeverityGlyph({ word, state }: { word: string; state: string }) {
  const { icon: Icon, ink } = SEVERITY_MARKS[word] ?? SEVERITY_MARKS.info!;
  return <Icon aria-hidden data-state={state} className={ink} />;
}

const TH = "px-4 py-1.5 text-left text-xs font-medium whitespace-nowrap text-muted-foreground";
const TD = "px-4 py-1.5 align-top";

function DataTable({ columns, label, id, children }: {
  columns: readonly string[];
  label: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <table id={id} aria-label={label} className="w-full border-collapse text-sm">
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col" className={TH}>{column}</th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

export function DebugSurface() {
  const debug = useDebug();
  const status = useStatus();
  const knowledge = useKnowledge();
  const search = useTextSearch();
  const requests = useRequests();
  return (
    <DiagnosticsFrame status={status} knowledge={knowledge} search={search} requests={requests}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-none flex-wrap items-end gap-3">
          <header className="min-w-0 flex-1" data-testid="debug-header">
            <h2 className="m-0 text-sm font-semibold">{debug.title}</h2>
            <p data-surface-line="" className="m-0 text-xs text-muted-foreground">{debug.subtitle}</p>
          </header>
          {debug.showFilters && (
            <div className="flex flex-none flex-wrap gap-2" data-testid="debug-filters">
              {debug.filters.map((filter) => (
                <FilterChip key={filter.key} label={filter.label} count={filter.badge}
                  hint={filter.title} selected={filter.selected} onPress={filter.onPress} />
              ))}
            </div>
          )}
        </div>
        <div data-testid="debug-log" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card">
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            {debug.showFilters && (
              <div className="flex flex-none items-center gap-3 border-b px-4 py-2">
                <Input
                  aria-label={debug.matchLabel}
                  placeholder={debug.matchLabel}
                  value={debug.typed}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => debug.onType(event.target.value)}
                  className="max-w-[260px] flex-1"
                />
                <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground tabular-nums" data-testid="debug-counts">{debug.counts}</span>
              </div>
            )}
            {debug.stated.length > 0 && <StatedProgress panes={debug.stated} />}
            <div ref={debug.scroller} className="min-h-0 flex-1 overflow-auto py-1.5" data-testid="debug-lines" onScroll={debug.onScroll}>
              {debug.showEmptyFeed ? <Empty {...debug.empty.feed} />
                : debug.showNoMatch ? <Empty {...debug.empty.noMatch} />
                  : (
                    <DataTable columns={debug.logColumns} label={debug.title}>
                      {debug.logRows.map((line) => (
                        <tr key={line.key} className="border-t first:border-t-0">
                          <td className={cn(TD, "text-xs whitespace-nowrap text-muted-foreground tabular-nums")}>{line.time}</td>
                          <td className={TD}>
                            <span data-testid="debug-event" title={line.title} className="font-mono text-xs whitespace-nowrap text-muted-foreground">{line.name}</span>
                          </td>
                          <td className={TD}><SeverityMark word={line.severity} state={line.pill} /></td>
                          <td className={TD}><span className="font-mono text-[13px] [overflow-wrap:anywhere]" data-testid="debug-message">{line.message}</span></td>
                          <td className={TD}>{line.rawKept && <span className="text-xs text-muted-foreground" title={line.rawTitle}>{line.rawKept}</span>}</td>
                        </tr>
                      ))}
                    </DataTable>
                  )}
            </div>
            {debug.showBehind && (
              <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-end gap-3 border-t bg-card px-4 py-2">
                <span className="text-xs text-muted-foreground tabular-nums" data-testid="debug-behind">{debug.behindWord}</span>
                <Button variant="ghost" size="sm" onClick={debug.jumpToBottom} aria-label={debug.jumpLabel}>
                  {debug.jumpWord}
                </Button>
              </div>
            )}
          </div>
          <section data-slot="diagnostics-band" className="flex h-44 flex-none flex-col border-t bg-card">
            <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="diagnostics-dock">
              <div className="flex flex-none items-baseline gap-3 border-b px-4 py-1.5">
                <span className="text-xs font-medium text-muted-foreground">{debug.dockTitle}</span>
                {debug.groupedWord && <span className="text-xs text-muted-foreground">{debug.groupedWord}</span>}
                {debug.scope && <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground" data-testid="diagnostics-scope">{debug.scope}</span>}
                {debug.portsWord && <span className="overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground tabular-nums" data-testid="diagnostics-ports"
                  title={debug.portsTitle}>{debug.portsWord}</span>}
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                {debug.groups.map((group) => (
                  <Fragment key={group.key}>
                    <div className="px-4 py-1.5">
                      {/* `aria-expanded` with the id of what it expands: a claim a reader
                          cannot follow without the other half. The id is the group's key,
                          which is already unique across the dock. */}
                      <Button variant="ghost" size="sm" aria-expanded={group.expanded}
                        aria-controls={`dock-group-${group.key}`}
                        title={group.title} onClick={group.onToggle}>
                        <span aria-hidden="true">{group.glyph}</span>
                        <SeverityGlyph word={group.key} state={group.pill} />
                        {group.label}
                      </Button>
                    </div>
                    {group.expanded && (
                      <DataTable columns={debug.dockColumns} label={group.label}
                        id={`dock-group-${group.key}`}>
                        {group.rows.map((row) => (
                          <tr key={row.key} className="border-t">
                            <td className={TD}>{row.path !== null && (
                              <div className="flex flex-col items-start gap-1">
                                {row.onDisk ? (
                                  <Button variant="ghost" size="sm" data-testid="diagnostic-path"
                                    title={row.pathTitle} onClick={row.onOpen}>
                                    <PathLabel path={row.path} /><span className="text-xs tabular-nums text-muted-foreground">{row.at}</span>
                                  </Button>
                                ) : (
                                  <>
                                    <Button variant="ghost" size="sm" data-testid="diagnostic-path-plain"
                                      disabled={true} aria-describedby={`${row.key}-why`} onClick={row.onOpen}>
                                      <PathLabel path={row.path} /><span className="text-xs tabular-nums text-muted-foreground">{row.at}</span>
                                    </Button>
                                    {/* The reason a press is refused, on screen beside the
                                        control and read with it. Written with a value rather
                                        than as the bare attribute so docs/INDICATION.md's grep
                                        counts this site. */}
                                    <span id={`${row.key}-why`} className="text-xs text-muted-foreground">{row.noRoute}</span>
                                  </>
                                )}
                              </div>
                            )}</td>
                            <td className={TD}>
                              <Button variant="ghost" size="sm" aria-pressed={row.selected}
                                title={row.title} onClick={row.onSelect}
                                className={cn("max-w-full min-w-0", row.selected && "bg-accent")}>
                                <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{row.message}</span>
                              </Button>
                            </td>
                            <td className={cn(TD, "text-xs text-muted-foreground")}>{row.source}</td>
                            <td className={cn(TD, "text-xs text-muted-foreground")}><span data-testid="diagnostic-route"
                              title={row.routeTitle}>{row.routeWord}</span></td>
                          </tr>
                        ))}
                      </DataTable>
                    )}
                  </Fragment>
                ))}
                {debug.readingWord && <div className="px-4 py-2 text-xs text-muted-foreground">{debug.readingWord}</div>}
                {debug.showQueryProblem && <Empty {...debug.empty.query} />}
                {debug.showUnread && <Empty {...debug.empty.unread} />}
                {debug.showEmptyDock && <Empty {...debug.empty.dock} />}
              </div>
            </div>
          </section>
        </div>
      </div>
    </DiagnosticsFrame>
  );
}

function StatedProgress({ panes }: { panes: ReturnType<typeof useDebug>["stated"] }) {
  return (
    <div data-testid="debug-progress" className="flex-none border-b px-4 py-2">
      {panes.map((pane) => (
        <div key={pane.id} className="flex items-baseline gap-4 text-xs" data-testid="debug-progress-row">
          {/* Retain the standing strip's measured column: the longest event is 142.8px in
              the mono face, with 146px reserved to keep it whole. */}
          <span data-testid="debug-event" className="flex-none overflow-hidden text-ellipsis whitespace-nowrap font-mono text-muted-foreground"
            style={{ flexBasis: 146 }}>{pane.event}</span>
          <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-mono">{pane.name}</span>
          <span className="flex-none font-mono tabular-nums" title={pane.title}>{pane.label}</span>
          <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-muted-foreground">{pane.attribution}</span>
        </div>
      ))}
    </div>
  );
}
