import { Button } from "../../design/glow/Button";
import { Field } from "../../design/glow/Field";
import { Select } from "../../design/glow/Select";
import type { useVerdict } from "./useVerdict";

export function VerdictBar({ verdict }: { verdict: ReturnType<typeof useVerdict> }) {
  return (
    <section className="review-band col selectable" aria-label="Task verdict" style={{ gap: "var(--sp-3)" }}>
      <div className="row" style={{ gap: "var(--sp-3)" }}>
        <span className="label">Task verdict</span>
        <Button variant="ghost" size="inline" onClick={verdict.refresh}
          {...(verdict.loading || verdict.busy ? { disabled: true, disabledReason: verdict.busy ? "Recording the verdict" : "Reading pending verdicts" } : { disabled: false })}>
          Refresh verdicts
        </Button>
      </div>
      {verdict.loading && <p className="meta">Reading pending verdicts.</p>}
      {verdict.problem && <p className="meta tone-red" role="alert">{verdict.problem}</p>}
      {verdict.empty && <p className="meta">No Task is awaiting a verdict. Move an In progress card to Review and approval on the Board.</p>}
      {verdict.picker && <Select {...verdict.picker} />}
      {verdict.chosen && <>
        {verdict.facts.map((fact) => <p key={fact} className="meta" style={{ margin: 0 }}>{fact}</p>)}
        <Field kind="text" label="Verdict note" value={verdict.note} onChange={verdict.onNote}
          note="Required for Send back and Reject. Only this note is sent as a next prompt." />
        <div className="row" style={{ gap: "var(--sp-3)", flexWrap: "wrap" }}>
          {verdict.actions.map((action) => <Button key={action.verdict} variant="ghost" size="inline"
            onClick={action.onClick} {...action.disabled}>{action.label}</Button>)}
        </div>
      </>}
    </section>
  );
}
