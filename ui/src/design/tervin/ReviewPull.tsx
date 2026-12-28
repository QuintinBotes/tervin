/**
 * Review's Pull request: one from any branch `origin` has (#1016).
 *
 * **Presentational**: every word and action comes from `surfaces/review/useBranchPull.ts`. What goes
 * and where is drawn, and can be changed, above the one button that sends it.
 */

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useBranchPull } from "@/surfaces/review/useBranchPull";
import { Picker } from "./Picker";
import { EditBox } from "./ReviewGit";
import { Said } from "./ReviewHistory";
import { t } from "@/lib/strings";

export function PullRows({ pull }: { pull: ReturnType<typeof useBranchPull> }) {
  const { create, existing } = pull;
  const branches = [{ label: t("reviewPull.branchesOnOrigin"), rows: pull.branches }];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-72">
          <Picker label={t("reviewPull.copyOfTheRepo")} placeholder={t("reviewPull.copyOfTheRepo")} value={pull.root} onChange={pull.onRoot}
            groups={[{ label: t("reviewPull.copiesOfTheRepo"), rows: pull.checkouts }]} />
        </div>
        <span className="text-xs text-muted-foreground">{t("reviewPull.from")}</span>
        <div className="w-72">
          <Picker searchable label={t("reviewPull.branchToOpenItFrom")} placeholder={pull.from ?? t("reviewPull.chooseAPushedBranch")} value={pull.from} onChange={pull.onFrom} groups={branches} />
        </div>
        <span className="text-xs text-muted-foreground">{t("reviewPull.into")}</span>
        <div className="w-72">
          <Picker searchable label={t("reviewPull.branchItGoesInto")} placeholder={pull.into ?? t("reviewPull.chooseABranch")} value={pull.into} onChange={pull.onInto} groups={branches} />
        </div>
      </div>
      <Said problem={pull.problem} sentence={pull.sentence} />
      {existing && (
        <section aria-label={t("reviewPull.pullRequest")} className="flex flex-col gap-1 rounded-xl border bg-card px-3.5 py-3">
          <h2 className="m-0 text-[15px] font-semibold [overflow-wrap:anywhere]">{existing.title}</h2>
          <p className="m-0 text-xs text-muted-foreground">{existing.line}</p>
          <p className="m-0 font-mono text-xs [overflow-wrap:anywhere]">{existing.url}</p>
        </section>
      )}
      {pull.facts.length > 0 && (
        <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
          {pull.facts.map((fact) => (
            <div key={fact.name} className="contents">
              <dt className="text-muted-foreground">{fact.name}</dt>
              <dd className="m-0 font-mono [overflow-wrap:anywhere]">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {pull.commits.length > 0 && (
        <ul aria-label={t("reviewPull.commitsItHolds")} className="m-0 flex max-h-60 list-none flex-col gap-0.5 overflow-auto p-0 font-mono text-xs">
          {pull.commits.map((line, i) => <li key={i} className="[overflow-wrap:anywhere]">{line}</li>)}
        </ul>
      )}
      {pull.more && <p className="m-0 text-xs text-muted-foreground">{pull.more}</p>}
      {pull.unpushed && <p className="m-0 text-xs">{pull.unpushed}</p>}
      {pull.onPush && <div><Button variant="outline" onClick={pull.onPush}>{t("reviewPull.commitAndPush")}</Button></div>}
      {create && (
        <section aria-label={t("reviewPull.newPullRequest")} className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
          <Input aria-label={t("reviewPull.title")} readOnly={pull.busy} value={create.title} onChange={(event) => create.onTitle(event.target.value)} />
          <EditBox label={t("reviewPull.text")} text={create.body} readOnly={pull.busy} onText={create.onBody} />
          <p className="m-0 text-xs text-muted-foreground">{t("reviewPull.createRunsThisOnceWith")}</p>
          <pre data-testid="pull-command" className="m-0 overflow-auto rounded-xl border bg-muted px-3.5 py-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
            {create.command}
          </pre>
          <div className="flex items-center gap-2.5">
            <Button disabled={pull.busy || !create.ready} onClick={create.onPress}>{create.label}</Button>
            {!create.ready && <span className="text-xs text-muted-foreground">{t("reviewPull.writeATitleFirst")}</span>}
          </div>
        </section>
      )}
      {pull.failure && <p role="alert" className="m-0 text-xs whitespace-pre-wrap [overflow-wrap:anywhere] text-destructive">{pull.failure}</p>}
      {pull.done && <p role="status" className="m-0 text-xs [overflow-wrap:anywhere]">{pull.done}</p>}
    </>
  );
}
