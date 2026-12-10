/**
 * Review's git sections and views (spec 013): what two agents both changed, and the
 * conflicts, history, stashes and rebase behind a merge.
 *
 * **Presentational**, as `Review.tsx` is: every word and action comes from a hook in
 * `surfaces/review`, and this is here because Tailwind reads this folder.
 */

import type { ReactNode } from "react";
import { Files } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Press, useConflicts } from "@/surfaces/review/useConflicts";
import type { useOverlap } from "@/surfaces/review/useOverlap";

/** A titled band above the change sets, scrolling inside itself so it never hides them. */
function Section({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      data-testid={`review-${title.toLowerCase()}`}
      className={cn("flex max-h-64 flex-none flex-col gap-1.5 overflow-auto border-b px-3 py-2 text-xs select-text", className)}
    >
      <h2 className="m-0 text-xs font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="m-0 text-destructive">{children}</p>;
}

export function OverlapSection({ overlap }: { overlap: ReturnType<typeof useOverlap> }) {
  return (
    <Section title="Overlap">
      {overlap.problem && <Problem>{overlap.problem}</Problem>}
      {overlap.sentence && <p className="m-0 text-muted-foreground">{overlap.sentence}</p>}
      {overlap.unread.map((line) => <p key={line} className="m-0 text-muted-foreground">{line}</p>)}
      {overlap.rows.map((row) => (
        <div key={row.path} data-testid="review-overlap-row" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Files aria-hidden className="size-3.5 flex-none text-muted-foreground" />
          <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{row.path}</span>
          <span className="min-w-0 flex-1 text-muted-foreground">{row.by}</span>
          {row.open.map((go) => (
            <Button key={go.label} variant="outline" size="sm" onClick={go.onPress}>{go.label}</Button>
          ))}
        </div>
      ))}
    </Section>
  );
}

/** A button, and the sentence that stands in front of it once it is pressed. */
function Asks({ press, busy, destructive = true }: { press: Press; busy: boolean; destructive?: boolean }) {
  if (!press.confirm) {
    return <Button variant="outline" size="sm" disabled={busy} onClick={press.onPress}>{press.label}</Button>;
  }
  return (
    <div role="group" aria-label="Confirm" className="flex w-full flex-wrap items-center gap-2">
      <span className={destructive ? "text-destructive" : undefined}>{press.confirm.text}</span>
      <Button variant={destructive ? "destructive" : "default"} size="sm" disabled={busy} onClick={press.confirm.onConfirm}>
        {press.label}
      </Button>
      <Button variant="outline" size="sm" onClick={press.confirm.onCancel}>Cancel</Button>
    </div>
  );
}

/** What is unmerged in each checkout, one block and one choice at a time. */
export function ConflictsSection({ conflicts }: { conflicts: ReturnType<typeof useConflicts> }) {
  const { busy } = conflicts;
  return (
    <Section title="Conflicts" className="max-h-[45vh]">
      {conflicts.problem && <Problem>{conflicts.problem}</Problem>}
      {conflicts.done && <p role="status" className="m-0">{conflicts.done}</p>}
      {conflicts.sentence && <p className="m-0 text-muted-foreground">{conflicts.sentence}</p>}
      {conflicts.unread.map((line) => <p key={line} className="m-0 text-muted-foreground">{line}</p>)}
      {conflicts.rows.map((row) => (
        <div key={row.key} data-testid="review-conflict" className="flex flex-col gap-2">
          <h3 className="m-0 text-sm font-semibold">{row.title}</h3>
          {row.lines.map((line) => <p key={line} className="m-0 text-muted-foreground">{line}</p>)}
          {row.files.map((file) => (
            <article key={file.key} data-testid="review-conflict-file" className="flex flex-col gap-2 rounded-xl border bg-card px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 font-mono font-medium [overflow-wrap:anywhere]">{file.path}</span>
                {file.whole.map((press) => <Asks key={press.label} press={press} busy={busy} />)}
              </div>
              {file.problem && <p className="m-0 text-muted-foreground">{file.problem}</p>}
              {file.blocks.map((block) => (
                <div key={block.key} role="group" aria-label={block.title} className="flex flex-col gap-1.5 border-t pt-2">
                  <span className="text-muted-foreground">{block.title}</span>
                  <div className="flex flex-wrap gap-2">
                    {block.sides.map((side) => (
                      <div key={side.name} className="flex min-w-60 flex-1 flex-col gap-0.5">
                        <span className="font-medium">{side.name}</span>
                        <pre className="m-0 overflow-auto rounded-md bg-muted px-2 py-1 font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {side.text === "" ? <span className="text-muted-foreground">No lines</span> : side.text}
                        </pre>
                      </div>
                    ))}
                  </div>
                  {block.edit ? (
                    <div className="flex flex-col gap-1.5">
                      <textarea
                        aria-label={block.edit.label}
                        value={block.edit.text}
                        rows={Math.min(16, block.edit.text.split("\n").length + 1)}
                        onChange={(event) => block.edit?.onText(event.target.value)}
                        className="w-full rounded-md border bg-background px-2 py-1 font-mono text-xs"
                      />
                      <div className="flex gap-2">
                        <Button size="sm" disabled={busy} onClick={block.edit.onSave}>Use this</Button>
                        <Button variant="outline" size="sm" onClick={block.edit.onCancel}>Cancel</Button>
                      </div>
                    </div>
                  ) : block.actions.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {block.actions.map((action) => (
                        <Button key={action.label} variant="outline" size="sm" disabled={busy} onClick={action.onPress}>
                          {action.label}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </article>
          ))}
          {row.presses.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {row.presses.map((press) => <Asks key={press.label} press={press} busy={busy} />)}
            </div>
          )}
        </div>
      ))}
    </Section>
  );
}
