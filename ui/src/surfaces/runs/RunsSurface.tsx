import { Button } from "../../design/glow/Button";
import { Empty } from "../../design/glow/Empty";
import { Panel } from "../../design/glow/Panel";
import { Cell, Row, Table } from "../../design/glow/Table";
import { RunTrace } from "./RunTrace";
import { useRuns } from "./useRuns";

export function RunsSurface() {
  const runs = useRuns();
  return (
    <div className="col grow" data-testid="runs-surface" style={{ gap: "var(--sp-5)", padding: "var(--sp-4)", minWidth: 0, minHeight: 0, overflow: "auto" }}>
      <Panel>
        <div className="col" style={{ gap: "var(--sp-2)", padding: "var(--sp-5)" }}>
          <span className="label">runs</span>
          <h1 className="surface-title">Runs</h1>
          <p className="surface-line">{runs.line}</p>
        </div>
      </Panel>
      <form className="row" aria-label="Filter runs" onSubmit={(event) => { event.preventDefault(); runs.apply(); }} style={{ gap: "var(--sp-3)", flexWrap: "wrap", alignItems: "end" }}>
        <label className="col meta">Task id<input className="glow-field" value={runs.taskId} onChange={(event) => runs.setTaskId(event.target.value)} /></label>
        <label className="col meta">Spec hash<input className="glow-field" value={runs.specHash} onChange={(event) => runs.setSpecHash(event.target.value)} /></label>
        <Button variant="ghost" onClick={runs.apply}>Apply filters</Button>
        <Button variant="ghost" onClick={runs.reset}>Reset filters</Button>
        <Button variant="ghost" onClick={runs.reload}>Refresh runs</Button>
      </form>
      <div className="row" style={{ gap: "var(--sp-3)", alignItems: "center", flexWrap: "wrap" }}>
        <Button variant="ghost" onClick={runs.verify} {...(runs.checking ? { disabled: true, disabledReason: "The chain check is running." } : { disabled: false })}>Verify chain</Button>
        <p className="meta">Tamper-evident, not signed. Anything that can write this database can also reseal its rows.</p>
      </div>
      {runs.verification && <p className="meta" data-testid="runs-verification">{runs.verification}</p>}
      {runs.reading && <p className="meta" role="status">Reading runs...</p>}
      {runs.problem && (
        <div data-testid="runs-unreadable">
          <Empty absent="The runs could not be read" route={{ kind: "control", label: "Read runs again", onPress: runs.reload }}>
            <p className="meta">{runs.problem}</p>
          </Empty>
        </div>
      )}
      {!runs.reading && !runs.problem && runs.rows.length === 0 && (
        <div data-testid="runs-empty">
          <Empty absent="No runs match this page" route={runs.hasFilter
            ? { kind: "control", label: "Show newest runs", onPress: runs.reset }
            : { kind: "chord", action: "pane.new", otherwise: "New pane in the command palette", does: "opens a shell; its finished commands appear here." }} />
        </div>
      )}
      {!runs.reading && !runs.problem && runs.rows.length > 0 && (
        <>
          <p className="meta" data-testid="runs-count">{runs.count}</p>
          <div className="row" style={{ gap: "var(--sp-5)", flexWrap: "wrap", alignItems: "start", minWidth: 0 }}>
            <div className="col grow" style={{ minWidth: 0, overflow: "auto" }}>
              <Panel>
                <Table columns={["Run", "Actor", "Outcome", "Gate", "Started", "Duration"]} label="Recorded runs">
                  {runs.rows.map((row) => (
                    <Row key={row.id} selected={row.selected} onClick={row.select}>
                      <Cell>
                        <span className="mono meta">{row.id}</span>
                        <p style={{ overflowWrap: "anywhere" }}>{row.intent}</p>
                        {row.task !== null && <span className="meta">Task {row.task}</span>}
                      </Cell>
                      <Cell>{row.actor}</Cell>
                      <Cell>{row.outcome}</Cell>
                      <Cell><span title={row.enforceable ? "Tervin could stop this action." : "This was not an enforceable gate."}>{row.gate}</span></Cell>
                      <Cell>{row.started}</Cell>
                      <Cell>{row.duration}</Cell>
                    </Row>
                  ))}
                </Table>
              </Panel>
              {runs.hasOlder && <Button variant="ghost" onClick={runs.older}>Older runs</Button>}
            </div>
            <div className="col grow" style={{ gap: "var(--sp-3)", minWidth: 0, flexBasis: "50%" }}>
              {runs.selectedId === null && <p className="meta">Select a Run to read its trace.</p>}
              {runs.traceReading && <p className="meta" role="status">Reading the selected trace...</p>}
              {runs.traceProblem && (
                <div data-testid="runs-trace-unreadable">
                  <Empty absent="The trace could not be read" route={{ kind: "control", label: "Read trace again", onPress: runs.retryTrace }}>
                    <p className="meta">{runs.traceProblem}</p>
                  </Empty>
                </div>
              )}
              {runs.trace && (
                <>
                  <div className="row" style={{ gap: "var(--sp-3)", flexWrap: "wrap" }}>
                    <Button variant="ghost" onClick={runs.copy} {...(runs.copying ? { disabled: true, disabledReason: "The selected trace is being copied." } : { disabled: false })}>Copy as Markdown</Button>
                  </div>
                  {runs.copyResult && <p className="meta" role="status">{runs.copyResult}</p>}
                  <RunTrace trace={runs.trace} />
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
