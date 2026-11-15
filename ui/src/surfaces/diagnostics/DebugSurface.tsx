import { Fragment } from "react";
import { Button, Cell, Chip, Empty, Field, Panel, Pill, Row, Table } from "../../design/glow";
import { PathLabel } from "../../lib/pathlabel";
import { DiagnosticsFrame } from "../../design/tervin/Diagnostics";
import { useDebug } from "./useDebug";
import { useStatus } from "./useStatus";

/**
 * Diagnostics (spec 048, T081). The page, the header and the four status cards are drawn by
 * `design/tervin/Diagnostics.tsx`, which Tailwind reads. The event log and the diagnostics
 * dock below them are still the Glow pieces they were: not redrawn in this pass, and the
 * empty states `components/empty.dom.test.tsx` reads stay in this file.
 */
export function DebugSurface() {
  const debug = useDebug();
  const status = useStatus();
  return (
    <DiagnosticsFrame status={status}>
    <div className="col grow" style={{ minWidth: 0, minHeight: 0, gap: "var(--sp-5)" }}>
      <div className="row" style={{ flex: "none", alignItems: "flex-end", gap: "var(--sp-4)", flexWrap: "wrap" }}>
        <header className="surface-head grow" data-testid="debug-header">
          <h2 className="surface-title">{debug.title}</h2>
          <p className="surface-line">{debug.subtitle}</p>
        </header>
        {debug.showFilters && (
          <div className="row" data-testid="debug-filters"
            style={{ flex: "none", gap: "var(--sp-2)", flexWrap: "wrap" }}>
            {debug.filters.map((filter) => (
              <Chip key={filter.key} kind="filter" label={filter.label} badge={filter.badge}
                title={filter.title} selected={filter.selected} onPress={filter.onPress} />
            ))}
          </div>
        )}
      </div>
      <div className="col grow" data-testid="debug-log" style={{
        minWidth: 0, minHeight: 0, border: "1px solid var(--tervin-hairline)",
        borderRadius: "var(--radius-panel)", overflow: "hidden",
      }}>
        <div className="col grow" style={{ position: "relative", minHeight: 0, minWidth: 0 }}>
          {debug.showFilters && (
            <div className="row" style={{ flex: "none", gap: "var(--sp-3)",
              padding: "var(--sp-2) var(--sp-6)", alignItems: "center",
              borderBottom: "1px solid var(--tervin-hairline)" }}>
              <Field kind="text" label={debug.matchLabel} value={debug.typed} onChange={debug.onType} />
              <span className="meta tabular truncate grow" data-testid="debug-counts">{debug.counts}</span>
            </div>
          )}
          {debug.stated.length > 0 && <StatedProgress panes={debug.stated} />}
          <div ref={debug.scroller} className="grow" data-testid="debug-lines" onScroll={debug.onScroll}
            style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-3) 0" }}>
            {debug.showEmptyFeed ? <Empty {...debug.empty.feed} />
              : debug.showNoMatch ? <Empty {...debug.empty.noMatch} />
                : (
                  <Table columns={debug.logColumns} label={debug.title}>
                    {debug.logRows.map((line) => (
                      <Row key={line.key}>
                        <Cell numeric>{line.time}</Cell>
                        <Cell>
                          <span data-testid="debug-event" title={line.title} style={{
                            fontFamily: "var(--font-meta)", fontSize: "var(--text-chip)",
                            textTransform: "uppercase", color: "var(--tervin-muted)", whiteSpace: "nowrap",
                          }}>{line.name}</span>
                        </Cell>
                        <Cell><Pill state={line.pill} label={line.severity} /></Cell>
                        <Cell><span className="mono" data-testid="debug-message" style={{
                          overflowWrap: "anywhere", color: "var(--tervin-ink-2)",
                        }}>{line.message}</span></Cell>
                        <Cell>{line.rawKept && <span className="meta dim" title={line.rawTitle}>{line.rawKept}</span>}</Cell>
                      </Row>
                    ))}
                  </Table>
                )}
          </div>
          {debug.showBehind && (
            <div className="row" style={{ position: "absolute", left: 0, right: 0, bottom: 0,
              zIndex: 6, gap: "var(--sp-3)", padding: "var(--sp-2) var(--sp-6)",
              alignItems: "center", justifyContent: "flex-end", background: "var(--tervin-panel)",
              borderTop: "1px solid var(--tervin-hairline)" }}>
              <span className="meta tabular" data-testid="debug-behind">{debug.behindWord}</span>
              <Button variant="ghost" size="band" onClick={debug.jumpToBottom} label={debug.jumpLabel}>
                {debug.jumpWord}
              </Button>
            </div>
          )}
        </div>
        <Panel className="diagnostics-dock">
          <div className="col grow" data-testid="diagnostics-dock" style={{ minHeight: 0, minWidth: 0 }}>
            <div className="row" style={{ flex: "none", gap: "var(--sp-3)",
              padding: "var(--sp-1) var(--sp-6)", alignItems: "baseline",
              borderBottom: "1px solid var(--tervin-hairline)" }}>
              <span className="label">{debug.dockTitle}</span>
              {debug.groupedWord && <span className="meta dim">{debug.groupedWord}</span>}
              {debug.scope && <span className="meta truncate grow" data-testid="diagnostics-scope">{debug.scope}</span>}
              {debug.portsWord && <span className="meta truncate tabular" data-testid="diagnostics-ports"
                title={debug.portsTitle}>{debug.portsWord}</span>}
            </div>
            <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
              {debug.groups.map((group) => (
                <Fragment key={group.key}>
                  <div style={{ padding: "var(--sp-2) var(--sp-6)" }}>
                    {/* `expanded` and `controls` together, which is what `Button`'s own
                        note requires: `aria-expanded` without the id of what it expands is
                        a claim a reader cannot follow. The id is the group's key, which is
                        already unique across the dock. */}
                    <Button variant="ghost" size="band" expanded={group.expanded}
                      controls={`dock-group-${group.key}`}
                      title={group.title} onClick={group.onToggle}>
                      <span aria-hidden="true">{group.glyph}</span>
                      <Pill state={group.pill} label={group.label} />
                    </Button>
                  </div>
                  {group.expanded && (
                    <Table columns={debug.dockColumns} label={group.label}
                      id={`dock-group-${group.key}`}>
                      {group.rows.map((row) => (
                        <Row key={row.key}>
                          <Cell>{row.path !== null && (
                            <div className="col" style={{ alignItems: "flex-start", gap: "var(--sp-1)" }}>
                              {row.onDisk ? (
                                <Button variant="ghost" size="band" shrink testId="diagnostic-path"
                                  title={row.pathTitle} onClick={row.onOpen}>
                                  <PathLabel path={row.path} /><span className="meta tabular">{row.at}</span>
                                </Button>
                              ) : (
                                <Button variant="ghost" size="band" shrink testId="diagnostic-path-plain"
                                  disabled={true} disabledReason={row.noRoute} onClick={row.onOpen}>
                                  <PathLabel path={row.path} /><span className="meta tabular">{row.at}</span>
                                </Button>
                              )}
                            </div>
                          )}</Cell>
                          <Cell>
                            <Button variant="ghost" size="band" shrink pressed={row.selected}
                              title={row.title} onClick={row.onSelect}>
                              <span className="truncate">{row.message}</span>
                            </Button>
                          </Cell>
                          <Cell><span className="meta">{row.source}</span></Cell>
                          <Cell><span className="meta dim" data-testid="diagnostic-route"
                            title={row.routeTitle}>{row.routeWord}</span></Cell>
                        </Row>
                      ))}
                    </Table>
                  )}
                </Fragment>
              ))}
              {debug.readingWord && <div className="meta" style={{ padding: "var(--sp-3) var(--sp-6)" }}>{debug.readingWord}</div>}
              {debug.showQueryProblem && <Empty {...debug.empty.query} />}
              {debug.showUnread && <Empty {...debug.empty.unread} />}
              {debug.showEmptyDock && <Empty {...debug.empty.dock} />}
            </div>
          </div>
        </Panel>
      </div>
    </div>
    </DiagnosticsFrame>
  );
}

function StatedProgress({ panes }: { panes: ReturnType<typeof useDebug>["stated"] }) {
  return (
    <div data-testid="debug-progress" style={{ flex: "none", padding: "var(--sp-2) var(--sp-6)",
      borderBottom: "1px solid var(--tervin-hairline)" }}>
      {panes.map((pane) => (
        <div key={pane.id} className="row" data-testid="debug-progress-row" style={{
          gap: "var(--sp-5)", alignItems: "baseline", fontSize: "var(--text-secondary)",
        }}>
          {/* Retain the standing strip's measured column: the longest event is 142.8px
              in the chrome's mono with tracking, with 146px reserved to keep it whole. */}
          <span data-testid="debug-event" style={{ flex: "0 0 146px", fontFamily: "var(--font-meta)",
            fontSize: "var(--text-chip)", letterSpacing: "0.08em", textTransform: "uppercase",
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
            color: "var(--tervin-muted)" }}>{pane.event}</span>
          <span className="mono truncate" style={{ flex: "0 1 auto", color: "var(--tervin-ink-2)" }}>{pane.name}</span>
          <span className="mono tabular" style={{ flex: "none" }} title={pane.title}>{pane.label}</span>
          <span className="meta grow truncate">{pane.attribution}</span>
        </div>
      ))}
    </div>
  );
}
