/**
 * Review's Stashes and Rebase (spec 013 US4), and Checkpoints (spec 017).
 *
 * **Presentational**: every word and action comes from `surfaces/review/useRewrite.ts`. The
 * design draws neither page; both are composed from what it does draw.
 */

import { Button } from "@/components/ui/button";
import type { useCheckpoints, useRebase, useStashes } from "@/surfaces/review/useRewrite";
import { DiffView } from "./DiffView";
import { Picker } from "./Picker";
import { Asks, EditBox } from "./ReviewGit";
import { Said } from "./ReviewHistory";
import { t } from "@/lib/strings";

export function StashRows({ stashes }: { stashes: ReturnType<typeof useStashes> }) {
  const { busy } = stashes;
  return (
    <>
      <Said problem={stashes.problem} sentence={stashes.sentence} />
      {stashes.done && <p role="status" className="m-0 text-xs">{stashes.done}</p>}
      {stashes.rows.length > 0 && (
        <div className="w-72">
          <Picker label={t("reviewRewrite.applyTo")} placeholder={t("reviewRewrite.applyTo")} value={stashes.into} onChange={stashes.onInto}
            groups={[{ label: t("reviewRewrite.applyTo"), rows: stashes.checkouts }]} />
        </div>
      )}
      {stashes.rows.map((row) => (
        <article key={row.sha} data-testid="stash-row" className="flex flex-col overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-2 px-3.5 py-2">
            <button type="button" aria-expanded={row.open} onClick={row.onOpen}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-left font-medium hover:underline">
              {row.subject}
            </button>
            <span className="text-xs text-muted-foreground">{row.date}</span>
            {row.actions.map((action) => (
              <Button key={action.label} variant="outline" size="sm" disabled={busy} onClick={action.onPress}>{action.label}</Button>
            ))}
            <Asks press={row.drop} busy={busy} />
          </div>
          {row.fileProblem && <p role="alert" className="m-0 px-3.5 pb-2 text-xs text-destructive">{row.fileProblem}</p>}
          {row.files.map((file) => (
            <div key={file.path} className="border-t">
              <div className="px-3.5 py-1.5 font-mono text-xs [overflow-wrap:anywhere]">{file.path}</div>
              {file.binary ? <p className="m-0 px-3.5 pb-2 text-xs text-muted-foreground">{t("reviewRewrite.notText")}</p> : <DiffView hunks={file.hunks} />}
            </div>
          ))}
        </article>
      ))}
    </>
  );
}

export function RebaseRows({ rebase }: { rebase: ReturnType<typeof useRebase> }) {
  const { busy } = rebase;
  return (
    <>
      <div className="w-72">
        <Picker label={t("reviewRewrite.copyOfTheRepo")} placeholder={t("reviewRewrite.copyOfTheRepo")} value={rebase.root} onChange={rebase.onRoot}
          groups={[{ label: t("reviewRewrite.copiesOfTheRepo"), rows: rebase.checkouts }]} />
      </div>
      <Said problem={rebase.problem} sentence={rebase.sentence} />
      {rebase.done && <p role="status" className="m-0 text-xs">{rebase.done}</p>}
      {rebase.rows.length > 0 && (
        <ol className="m-0 flex list-none flex-col overflow-hidden rounded-xl border bg-card p-0">
          {rebase.rows.map((row) => (
            <li key={row.sha} data-testid="rebase-row" className="flex flex-col gap-2 border-b px-3.5 py-2 last:border-b-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs text-muted-foreground">{row.short}</span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{row.subject}</span>
                <div role="group" aria-label={t("reviewRewrite.whatBecomesOf", { subject: row.subject })} className="flex gap-1">
                  {row.verbs.map((verb) => (
                    <Button key={verb.label} size="sm" variant={verb.chosen ? "secondary" : "ghost"}
                      aria-pressed={verb.chosen} disabled={busy} onClick={verb.onPress}>
                      {verb.label}
                    </Button>
                  ))}
                </div>
              </div>
              {row.message && (
                <EditBox label={t("reviewRewrite.newMessageFor", { subject: row.subject })} text={row.message.text}
                  onText={row.message.onText} onLeave={row.message.onLeave} />
              )}
            </li>
          ))}
        </ol>
      )}
      {rebase.cannot && <p role="status" className="m-0 text-xs">{rebase.cannot}</p>}
      {rebase.command && (
        <pre data-testid="rebase-command" className="m-0 overflow-auto rounded-xl border bg-muted px-3.5 py-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
          {rebase.command}
        </pre>
      )}
      {rebase.run && <div className="flex"><Asks press={rebase.run} busy={busy} /></div>}
    </>
  );
}

export function CheckpointRows({ checkpoints }: { checkpoints: ReturnType<typeof useCheckpoints> }) {
  const { busy } = checkpoints;
  return (
    <>
      <div className="w-72">
        <Picker label={t("reviewRewrite.copyOfTheRepo")} placeholder={t("reviewRewrite.copyOfTheRepo")} value={checkpoints.root} onChange={checkpoints.onRoot}
          groups={[{ label: t("reviewRewrite.copiesOfTheRepo"), rows: checkpoints.checkouts }]} />
      </div>
      <Said problem={checkpoints.problem} sentence={checkpoints.sentence} />
      {checkpoints.done && <p role="status" className="m-0 text-xs">{checkpoints.done}</p>}
      {checkpoints.rows.length > 0 && (
        <ol className="m-0 flex list-none flex-col overflow-hidden rounded-xl border bg-card p-0">
          {checkpoints.rows.map((row) => (
            <li key={row.sha} data-testid="checkpoint-row" className="flex flex-wrap items-center gap-2.5 border-b px-3.5 py-2 last:border-b-0">
              <span className="font-mono text-xs text-muted-foreground">{row.short}</span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{row.label}</span>
              <span className="text-xs text-muted-foreground">{row.date}</span>
              {row.restore && <Asks press={row.restore} busy={busy} />}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
