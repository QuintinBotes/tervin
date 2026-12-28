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

export function PullRows({ pull }: { pull: ReturnType<typeof useBranchPull> }) {
  const { create, existing } = pull;
  const branches = [{ label: "Branches on origin", rows: pull.branches }];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-72">
          <Picker label="Copy of the repo" placeholder="Copy of the repo" value={pull.root} onChange={pull.onRoot}
            groups={[{ label: "Copies of the repo", rows: pull.checkouts }]} />
        </div>
        <span className="text-xs text-muted-foreground">From</span>
        <div className="w-72">
          <Picker searchable label="Branch to open it from" placeholder={pull.from ?? "Choose a pushed branch"} value={pull.from} onChange={pull.onFrom} groups={branches} />
        </div>
        <span className="text-xs text-muted-foreground">into</span>
        <div className="w-72">
          <Picker searchable label="Branch it goes into" placeholder={pull.into ?? "Choose a branch"} value={pull.into} onChange={pull.onInto} groups={branches} />
        </div>
      </div>
      <Said problem={pull.problem} sentence={pull.sentence} />
      {existing && (
        <section aria-label="Pull request" className="flex flex-col gap-1 rounded-xl border bg-card px-3.5 py-3">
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
        <ul aria-label="Commits it holds" className="m-0 flex max-h-60 list-none flex-col gap-0.5 overflow-auto p-0 font-mono text-xs">
          {pull.commits.map((line, i) => <li key={i} className="[overflow-wrap:anywhere]">{line}</li>)}
        </ul>
      )}
      {pull.more && <p className="m-0 text-xs text-muted-foreground">{pull.more}</p>}
      {pull.unpushed && <p className="m-0 text-xs">{pull.unpushed}</p>}
      {pull.onPush && <div><Button variant="outline" onClick={pull.onPush}>Commit and push</Button></div>}
      {create && (
        <section aria-label="New pull request" className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
          <Input aria-label="Title" readOnly={pull.busy} value={create.title} onChange={(event) => create.onTitle(event.target.value)} />
          <EditBox label="Text" text={create.body} readOnly={pull.busy} onText={create.onBody} />
          <p className="m-0 text-xs text-muted-foreground">
            Create runs this once, with the title and text above. It pushes nothing, and uncommitted work is not in it.
          </p>
          <pre data-testid="pull-command" className="m-0 overflow-auto rounded-xl border bg-muted px-3.5 py-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
            {create.command}
          </pre>
          <div className="flex items-center gap-2.5">
            <Button disabled={pull.busy || !create.ready} onClick={create.onPress}>{create.label}</Button>
            {!create.ready && <span className="text-xs text-muted-foreground">Write a title first.</span>}
          </div>
        </section>
      )}
      {pull.failure && <p role="alert" className="m-0 text-xs whitespace-pre-wrap [overflow-wrap:anywhere] text-destructive">{pull.failure}</p>}
      {pull.done && <p role="status" className="m-0 text-xs [overflow-wrap:anywhere]">{pull.done}</p>}
    </>
  );
}
