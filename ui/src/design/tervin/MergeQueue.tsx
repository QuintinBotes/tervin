/**
 * Review's merge queue (spec 013 US2). Presentational: every word comes from `useMergeQueue()`,
 * and this is here because Tailwind reads this folder.
 */

import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";
import type { useMergeQueue } from "@/surfaces/review/useMergeQueue";
import type { useMergeSets } from "@/surfaces/review/useMergeSets";
import { Problem, Section } from "./ReviewGit";
import { StateGlyph } from "./StateGlyph";

export function MergeQueueSection({ queue, together }: {
  queue: ReturnType<typeof useMergeQueue>;
  together: ReturnType<typeof useMergeSets>;
}) {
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
                  {check.sub && <span className="[overflow-wrap:anywhere] text-muted-foreground">{check.sub}</span>}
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
      <MergeTogether together={together} />
    </Section>
  );
}

/** Tasks a person has the queue merge all together or not at all (#829). */
function MergeTogether({ together }: { together: ReturnType<typeof useMergeSets> }) {
  if (!together.offered && together.sets.length === 0) return null;
  return (
    <div role="group" aria-label={t("mergeSet.title")} className="flex flex-col gap-1.5">
      <h3 className="m-0 text-xs font-medium text-muted-foreground">{t("mergeSet.title")}</h3>
      {together.sets.map((set) => (
        <div key={set.id} data-testid="merge-set" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {set.tasks.map((task) => <span key={task.id}>{task.text}</span>)}
          <Button variant="outline" size="sm" aria-label={set.label} disabled={together.busy} onClick={set.onBreak}>
            {t("mergeSet.break")}
          </Button>
        </div>
      ))}
      {together.offered && (
        <>
          <p className="m-0 text-muted-foreground">{t("mergeSet.how")}</p>
          {together.rows.map((row) => (
            <label key={row.id} className="flex items-center gap-2">
              <input type="checkbox" checked={row.checked} disabled={together.busy} onChange={row.onToggle} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{row.title}</span>
            </label>
          ))}
          <div>
            <Button variant="outline" size="sm" disabled={!together.onLook} onClick={together.onLook ?? undefined}>
              {t(together.busy ? "mergeSet.looking" : "mergeSet.look")}
            </Button>
          </div>
        </>
      )}
      {together.problem && <Problem>{together.problem}</Problem>}
      {together.seen && (
        <div role="status" className="flex flex-col gap-1">
          {together.seen.map((line) => <p key={line} className="m-0 [overflow-wrap:anywhere]">{line}</p>)}
          <p className="m-0 text-muted-foreground">{t("mergeSet.then")}</p>
          <div>
            <Button variant="outline" size="sm" disabled={together.busy} onClick={together.onMake}>{t("mergeSet.make")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
