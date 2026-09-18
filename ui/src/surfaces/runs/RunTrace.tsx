import { GATE_LABEL, OUTCOME_LABEL, gateWasEnforceable, type Trace } from "../../lib/api";
import { Panel } from "../../design/glow/Panel";

function inlineText(encoded: string): string {
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0)));
  } catch {
    return "The stored inline output could not be decoded.";
  }
}

export function RunTrace({ trace }: { trace: Trace }) {
  const { run, block } = trace;
  const unreadable = trace.event_rows_read - trace.events.length;
  return (
    <Panel className="col">
      <section data-testid="run-trace" aria-label="Selected run trace" className="col" style={{ gap: "var(--sp-4)", padding: "var(--sp-5)", minWidth: 0 }}>
        <h2 style={{ margin: 0 }}>Run {run.id}</h2>
        <p className="mono" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{run.intent}</p>
        <p className="meta">{OUTCOME_LABEL[run.outcome]} · <span>{GATE_LABEL[run.gate]}</span></p>
        <p className="meta">{gateWasEnforceable(run.gate) ? "Tervin could stop this action." : run.gate === "observed" ? "Tervin observed this action and could not stop it." : "No gate was asked."}</p>
        <dl className="meta" style={{ margin: 0, overflowWrap: "anywhere" }}>
          <dt>Started</dt><dd>{run.started_at}</dd>
          <dt>Ended</dt><dd>{run.ended_at}</dd>
          <dt>Exit code</dt><dd>{run.exit_code ?? "No exit code was recorded."}</dd>
          <dt>Role</dt><dd>Role was not recorded on this Run; phase 5 adds role presentation.</dd>
          <dt>Task</dt><dd>{run.task_id !== null ? run.task_id : "Task linkage was not recorded on this Run; phase 3's Board launch records it for new attempts."}</dd>
          <dt>Spec hash</dt><dd>{run.spec_hash !== null ? run.spec_hash : "Spec linkage was not recorded on this Run; phase 3's Board launch records it for new attempts."}</dd>
          <dt>Cost</dt><dd>{run.cost_json !== null ? <pre style={{ whiteSpace: "pre-wrap" }}>{run.cost_json}</pre> : "Cost was not recorded; phase 4 adds the cost basis."}</dd>
        </dl>
        <p className="meta">Nested timelines belong to phase 5; this build records no parent Run links.</p>
        <p className="meta">The seal covers the Run row, not its mutable Block or Thread events.</p>
        <details>
          <summary>Recorded Run row and seal</summary>
          <pre className="mono meta" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(run, null, 2)}</pre>
        </details>
        <h3 style={{ margin: 0 }}>Named Block</h3>
        {block ? (
          <>
            <p className="mono" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{block.command}</p>
            <p className="meta">Block {block.id} · {block.status} · exit {block.exit_code ?? "not recorded"} · {block.duration_ms !== null ? `${block.duration_ms} ms` : "duration not recorded"}</p>
            <p className="meta">Stored inline output only; spill files are not read. {block.output.total_bytes} total bytes recorded.{block.output.truncated ? " Output was truncated." : ""}</p>
            <pre className="mono meta" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{inlineText(block.output.inline)}</pre>
            <details>
              <summary>Recorded Block fields</summary>
              <pre className="mono meta" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(block, null, 2)}</pre>
            </details>
          </>
        ) : <p className="meta">{run.block_id === null ? "This Run names no Block." : `The named Block is not available: ${run.block_id}.`}</p>}
        <h3 style={{ margin: 0 }}>Thread events</h3>
        <p className="meta">These are the Thread's events in stored order, not a causal timeline of this Run.</p>
        <p className="meta">{trace.event_rows_read} stored event rows read, limit {trace.event_limit}; {trace.events.length} decoded.{unreadable > 0 ? ` ${unreadable} could not be decoded.` : ""}</p>
        {trace.event_limit_reached && <p className="meta tone-amber">The read reached its limit; more Thread events may remain.</p>}
        {run.thread_id === null ? <p className="meta">This Run names no Thread.</p> : !trace.thread_present && <p className="meta">The Thread record is not present.</p>}
        {trace.event_rows_read === 0 && run.thread_id !== null && (
          <p className="meta">No Thread events were retained in this read. Retention may have pruned them; this does not mean nothing happened.</p>
        )}
        <ol className="col" style={{ gap: "var(--sp-4)", paddingLeft: "var(--sp-5)", margin: 0 }}>
          {trace.events.map((event) => {
            const risk = event.payload.risk;
            // A classifier's risk cannot grant an adapter the ability to hold a permission.
            const observed = (event.payload.type === "permission.requested" && event.payload.interceptable === false)
              || (typeof risk === "object" && risk !== null && "enforceable" in risk && risk.enforceable === false);
            return (
              <li key={event.id}>
                <div className="mono meta">{event.ts} · {event.payload.type}</div>
                <p style={{ overflowWrap: "anywhere" }}>{event.summary}</p>
                {observed && <p className="meta tone-amber">observed: Tervin could not stop this action</p>}
                <details>
                  <summary>Recorded event</summary>
                  <pre className="mono meta" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(event, null, 2)}</pre>
                </details>
              </li>
            );
          })}
        </ol>
      </section>
    </Panel>
  );
}
