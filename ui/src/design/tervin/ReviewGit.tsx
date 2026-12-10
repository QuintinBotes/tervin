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
import type { useOverlap } from "@/surfaces/review/useOverlap";

/** A titled band above the change sets, scrolling inside itself so it never hides them. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      data-testid={`review-${title.toLowerCase()}`}
      className="flex max-h-64 flex-none flex-col gap-1.5 overflow-auto border-b px-3 py-2 text-xs select-text"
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
