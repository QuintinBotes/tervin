/**
 * Review's merge queue (spec 013 US2). Presentational: every word comes from `useMergeQueue()`,
 * and this is here because Tailwind reads this folder.
 */

import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";
import type { useMergeQueue } from "@/surfaces/review/useMergeQueue";
import { Problem, Section } from "./ReviewGit";
import { StateGlyph } from "./StateGlyph";

export function MergeQueueSection({ queue }: { queue: ReturnType<typeof useMergeQueue> }) {
  return (
    <Section title={t("mergeQueue.title")}>
      {queue.problem && <Problem>{queue.problem}</Problem>}
      {queue.sentence && <p className="m-0 text-muted-foreground">{queue.sentence}</p>}
      {queue.rows.length > 0 && (
        <ol aria-label={t("mergeQueue.title")} className="m-0 flex list-none flex-col gap-2 p-0">
          {queue.rows.map((row) => (
            <li key={row.id} data-testid="merge-queue-row" className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono text-muted-foreground">#{row.position}</span>
                <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{row.title}</span>
                <StateGlyph state={row.state} />
              </div>
              {row.sub && <p className="m-0 [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">{row.sub}</p>}
              {row.voice && <p className="m-0 [overflow-wrap:anywhere] text-muted-foreground">{row.voice}</p>}
              {row.breaker && <p className="m-0 [overflow-wrap:anywhere] text-muted-foreground">{row.breaker}</p>}
              {row.checks.map((check) => (
                <div key={check.key} className="flex flex-col gap-1">
                  <span className={check.failed ? "text-destructive" : "text-muted-foreground"}>{check.text}</span>
                  {check.output && (
                    <pre className="m-0 max-h-32 overflow-auto rounded-md bg-muted px-2 py-1 font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {check.output}
                    </pre>
                  )}
                </div>
              ))}
              {row.override && <p className="m-0 text-muted-foreground">{row.override}</p>}
            </li>
          ))}
        </ol>
      )}
      {queue.next && (
        <div>
          <Button variant="outline" size="sm" disabled={queue.next.disabled} onClick={queue.next.onPress}>
            {t("mergeQueue.next")}
          </Button>
        </div>
      )}
    </Section>
  );
}
