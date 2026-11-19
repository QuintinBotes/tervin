import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Picker } from "@/design/tervin/Picker";
import type { useVerdict } from "./useVerdict";

/** One control, and the reason it is disabled drawn beside it rather than in a tooltip. */
function Action({ onClick, disabled, children }: {
  onClick: () => void;
  disabled: { disabled: true; disabledReason: string } | { disabled: false };
  children: ReactNode;
}) {
  const reasonId = useId();
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Button variant="outline" size="sm" onClick={onClick} disabled={disabled.disabled}
        aria-describedby={disabled.disabled ? reasonId : undefined}>
        {children}
      </Button>
      {disabled.disabled && <span id={reasonId} className="text-xs text-muted-foreground">{disabled.disabledReason}</span>}
    </span>
  );
}

export function VerdictBar({ verdict }: { verdict: ReturnType<typeof useVerdict> }) {
  const noteId = useId();
  const noteHint = useId();
  // The design draws no verdict bar. With nothing awaiting a verdict it is screen-reader
  // text only, and the header's Refresh reads verdicts again; it is drawn when a Task waits.
  const quiet = (verdict.empty || verdict.loading) && !verdict.problem && !verdict.picker && !verdict.chosen;
  return (
    <section
      className={quiet ? "sr-only" : "tv flex flex-none flex-col gap-2 border-b px-3 py-2 select-text"}
      aria-label="Task verdict"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">Task verdict</span>
        {!quiet && (
          <Action onClick={verdict.refresh}
            disabled={verdict.loading || verdict.busy ? { disabled: true, disabledReason: verdict.busy ? "Recording the verdict" : "Reading pending verdicts" } : { disabled: false }}>
            Refresh verdicts
          </Action>
        )}
      </div>
      {verdict.loading && <p className="text-xs text-muted-foreground">Reading pending verdicts.</p>}
      {verdict.problem && <p className="text-xs text-destructive" role="alert">{verdict.problem}</p>}
      {verdict.empty && <p className="text-xs text-muted-foreground">No Task is awaiting a verdict. Move an In progress card to Review and approval on the Board.</p>}
      {verdict.picker && <div className="max-w-md"><Picker {...verdict.picker} /></div>}
      {verdict.chosen && <>
        {verdict.sub && <p className="text-xs" data-testid="verdict-sub">{verdict.sub}</p>}
        {verdict.facts.map((fact) => <p key={fact} className="text-xs text-muted-foreground">{fact}</p>)}
        <div className="flex max-w-xl flex-col gap-1">
          <label htmlFor={noteId} className="text-xs font-medium text-muted-foreground">Verdict note</label>
          <Input id={noteId} value={verdict.note} onChange={(event) => verdict.onNote(event.target.value)}
            aria-describedby={noteHint} />
          <span id={noteHint} className="text-xs text-muted-foreground">Required for Send back and Reject. Only this note is sent as a next prompt.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {verdict.actions.map((action) => <Action key={action.verdict}
            onClick={action.onClick} disabled={action.disabled}>{action.label}</Action>)}
        </div>
      </>}
    </section>
  );
}
