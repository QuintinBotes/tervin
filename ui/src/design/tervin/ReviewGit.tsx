/**
 * Review's git sections and views (spec 013): what two agents both changed, and the
 * conflicts, history, stashes and rebase behind a merge.
 *
 * **Presentational**, as `Review.tsx` is: every word and action comes from a hook in
 * `surfaces/review`, and this is here because Tailwind reads this folder.
 */

import type { ReactNode } from "react";
import { Files } from "lucide-react";
import { ProofmeshFresh } from "@/components/ProofmeshFresh";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { useBreaker } from "@/surfaces/review/useBreaker";
import type { useConflicts } from "@/surfaces/review/useConflicts";
import type { useOverlap } from "@/surfaces/review/useOverlap";
import type { useReach } from "@/surfaces/review/useReach";
import type { Press } from "@/surfaces/review/usePresses";
import { t } from "@/lib/strings";

/** A titled band above the change sets, scrolling inside itself so it never hides them. */
export function Section({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      data-testid={`review-${title.toLowerCase().replaceAll(" ", "-")}`}
      className={cn("flex max-h-64 flex-none flex-col gap-1.5 overflow-auto border-b px-3 py-2 text-xs select-text", className)}
    >
      <h2 className="m-0 text-xs font-medium text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="m-0 text-destructive">{children}</p>;
}

export function OverlapSection({ overlap, importers }: {
  overlap: ReturnType<typeof useOverlap>;
  importers: (path: string) => ReactNode;
}) {
  return (
    <Section title={t("reviewGit.overlap")}>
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
          {importers(row.path)}
        </div>
      ))}
    </Section>
  );
}

/** What the change on screen reaches, in Proofmesh's words, after one press (#340). */
export function ReachSection({ reach }: { reach: ReturnType<typeof useReach> }) {
  if (!reach.offered) return null;
  return (
    <Section title={t("reviewGit.reach")}>
      <div>
        <Button variant="outline" size="sm" disabled={reach.busy} onClick={reach.onPress}>{reach.label}</Button>
      </div>
      {reach.problem && <Problem>{reach.problem}</Problem>}
      {reach.banner && <p className="m-0" data-testid="review-reach-banner">{reach.banner}</p>}
      {reach.banner && <ProofmeshFresh />}
      {reach.range && <p className="m-0 text-muted-foreground">{reach.range}</p>}
      {reach.uncommitted && <p className="m-0 text-muted-foreground">{reach.uncommitted}</p>}
      {reach.rows.map((row) => (
        <div key={row.key} data-testid="review-reach-row" className="flex flex-wrap gap-x-3 gap-y-1">
          <span className="min-w-0 font-mono [overflow-wrap:anywhere]">{row.where}</span>
          <span className="min-w-0 flex-1 text-muted-foreground">{row.text}</span>
        </div>
      ))}
      {reach.more && <p className="m-0 text-muted-foreground">{reach.more}</p>}
      {reach.tests && <p className="m-0">{reach.tests}</p>}
      {reach.testsIncomplete && <p className="m-0 text-muted-foreground">{reach.testsIncomplete}</p>}
      {reach.limitations.map((line) => <p key={line} className="m-0 text-muted-foreground">{line}</p>)}
    </Section>
  );
}

/** A button, and the sentence that stands in front of it once it is pressed. */
export function Asks({ press, busy }: { press: Press; busy: boolean }) {
  if (!press.confirm) {
    return <Button variant="outline" size="sm" disabled={busy} onClick={press.onPress}>{press.label}</Button>;
  }
  return (
    <div role="group" aria-label={t("reviewGit.confirm")} className="flex w-full flex-wrap items-center gap-2">
      <span className="text-destructive">{press.confirm.text}</span>
      <Button variant="destructive" size="sm" disabled={busy} onClick={press.confirm.onConfirm}>
        {press.label}
      </Button>
      <Button variant="outline" size="sm" onClick={press.confirm.onCancel}>{t("reviewGit.cancel")}</Button>
    </div>
  );
}

/** circuit-breaker's session here: what it holds, whose word each row is, and a person's three verbs (spec 022). */
export function BreakerSection({ breaker }: { breaker: ReturnType<typeof useBreaker> }) {
  const { busy } = breaker;
  return (
    <Section title={t("reviewGit.circuitBreaker")} className="max-h-[70vh]">
      {breaker.problem && <Problem>{breaker.problem}</Problem>}
      {breaker.done && <p role="status" className="m-0">{breaker.done}</p>}
      {breaker.place && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 [overflow-wrap:anywhere]">{breaker.place.text}</span>
          <Button variant="outline" size="sm" onClick={breaker.place.back.onPress}>{breaker.place.back.label}</Button>
        </div>
      )}
      {breaker.absent && <p className="m-0 text-muted-foreground">{breaker.absent}</p>}
      {breaker.header && <p className="m-0" data-testid="review-breaker-header">{breaker.header}</p>}
      {breaker.stale && <p className="m-0 font-medium">{breaker.stale}</p>}
      {breaker.stop && <p className="m-0">{breaker.stop}</p>}
      {([[t("reviewGit.hypotheses"), breaker.hypotheses], [t("reviewGit.experiments"), breaker.experiments], [t("reviewGit.gates"), breaker.gates]] as const)
        .filter(([, rows]) => rows.length > 0).map(([title, rows]) => (
          <div key={title} role="group" aria-label={title} className="flex flex-col gap-1">
            <h3 className="m-0 text-xs font-medium text-muted-foreground">{title}</h3>
            {rows.map((row) => (
              <div key={row.key} data-testid="review-breaker-row" className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 [overflow-wrap:anywhere]">{row.text}</span>
                {row.tag && <span className="text-muted-foreground">{row.tag}</span>}
                {"acknowledge" in row && row.acknowledge && <Asks press={row.acknowledge} busy={busy} />}
              </div>
            ))}
          </div>
        ))}
      {breaker.actions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {breaker.actions.map((press) => <Asks key={press.label} press={press} busy={busy} />)}
        </div>
      )}
      {breaker.elsewhere.map((go, at) => (
        <Button key={at} variant="outline" size="sm" className="self-start" onClick={go.onPress}>{go.label}</Button>
      ))}
    </Section>
  );
}

/** Text of several lines, as tall as it is up to a point. */
export function EditBox({ label, text, onText, onLeave, readOnly }: {
  label: string;
  text: string;
  onText: (text: string) => void;
  onLeave?: () => void;
  /** While what it holds is being sent, so nothing typed after the press is taken for sent. */
  readOnly?: boolean;
}) {
  return (
    <textarea
      aria-label={label}
      value={text}
      readOnly={readOnly}
      rows={Math.min(16, text.split("\n").length + 1)}
      onChange={(event) => onText(event.target.value)}
      onBlur={onLeave}
      className="w-full rounded-md border bg-background px-2 py-1 font-mono text-xs"
    />
  );
}

/** What is unmerged in each checkout, one block and one choice at a time. */
export function ConflictsSection({ conflicts }: { conflicts: ReturnType<typeof useConflicts> }) {
  const { busy } = conflicts;
  return (
    <Section title={t("reviewGit.conflicts")} className="max-h-[45vh]">
      {conflicts.problem && <Problem>{conflicts.problem}</Problem>}
      {conflicts.done && <p role="status" className="m-0">{conflicts.done}</p>}
      {conflicts.kept && (
        <div className="flex flex-col gap-1.5">
          <span>{conflicts.kept.label}</span>
          <EditBox label={conflicts.kept.label} text={conflicts.kept.text} onText={conflicts.kept.onText} />
          <div><Button variant="outline" size="sm" onClick={conflicts.kept.onClose}>{t("reviewGit.discardIt")}</Button></div>
        </div>
      )}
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
                          {side.text === "" ? <span className="text-muted-foreground">{t("reviewGit.noLines")}</span> : side.text}
                        </pre>
                      </div>
                    ))}
                  </div>
                  {block.edit ? (
                    <div className="flex flex-col gap-1.5">
                      <EditBox label={block.edit.label} text={block.edit.text} onText={block.edit.onText} />
                      <div className="flex gap-2">
                        <Button size="sm" disabled={busy} onClick={block.edit.onSave}>{t("reviewGit.useThis")}</Button>
                        <Button variant="outline" size="sm" onClick={block.edit.onCancel}>{t("reviewGit.cancel")}</Button>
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
