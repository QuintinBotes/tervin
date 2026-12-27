/**
 * Review's Commit and push, and Compare (#988).
 *
 * **Presentational**: every word and action comes from `surfaces/review/useCommit.ts`. The two
 * presses are two sections, and where a push goes is drawn above its button.
 */

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useCommit, useCompare } from "@/surfaces/review/useCommit";
import { Picker } from "./Picker";
import { CandidateDetail } from "./Review";
import { EditBox } from "./ReviewGit";
import { Said } from "./ReviewHistory";

type Commit = ReturnType<typeof useCommit>;

/** What the last press came to: git's own words, and what it and the hooks printed. */
function Answer({ answer }: { answer: Commit["answer"] }) {
  return (
    <>
      {answer.problem && (
        <p role="alert" className="m-0 text-xs whitespace-pre-wrap [overflow-wrap:anywhere] text-destructive">{answer.problem}</p>
      )}
      {answer.done && <p role="status" className="m-0 text-xs [overflow-wrap:anywhere]">{answer.done}</p>}
      {answer.output && (
        <pre aria-label="What git printed" className="m-0 max-h-60 overflow-auto rounded-xl border bg-muted px-3.5 py-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
          {answer.output}
        </pre>
      )}
    </>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5 rounded-xl border bg-card px-3.5 py-3">
      <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function CommitRows({ view }: { view: Commit }) {
  const { busy, commit, push, answer } = view;
  return (
    <>
      <div className="w-72">
        <Picker label="Copy of the repo" placeholder="Copy of the repo" value={view.root} onChange={view.onRoot}
          groups={[{ label: "Copies of the repo", rows: view.checkouts }]} />
      </div>
      <Part title="Commit">
        <Said problem={commit.problem} sentence={commit.sentence} />
        {commit.onPress && (
          <>
            <EditBox label="Commit message" text={commit.message} onText={commit.onMessage} />
            <div className="flex items-center gap-2.5">
              <Button disabled={busy || !commit.ready} onClick={commit.onPress}>{commit.label}</Button>
              {!commit.ready && <span className="text-xs text-muted-foreground">Write a message first.</span>}
              {commit.hooks && <span role="status" className="text-xs text-muted-foreground">{commit.hooks}</span>}
            </div>
          </>
        )}
        {answer.on === "commit" && <Answer answer={answer} />}
      </Part>
      <Part title="Push">
        <Said problem={push.problem} sentence={push.sentence} />
        {push.facts.length > 0 && (
          <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
            {push.facts.map((fact) => (
              <div key={fact.name} className="contents">
                <dt className="text-muted-foreground">{fact.name}</dt>
                <dd className="m-0 font-mono [overflow-wrap:anywhere]">{fact.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {push.commits.length > 0 && (
          <ul aria-label="Commits that go" className="m-0 flex list-none flex-col gap-0.5 p-0 font-mono text-xs">
            {push.commits.map((line) => <li key={line} className="[overflow-wrap:anywhere]">{line}</li>)}
          </ul>
        )}
        {push.more && <p className="m-0 text-xs text-muted-foreground">{push.more}</p>}
        {push.cannot && <p role="status" className="m-0 text-xs">{push.cannot}</p>}
        {push.command && (
          <pre data-testid="push-command" className="m-0 overflow-auto rounded-xl border bg-muted px-3.5 py-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
            {push.command}
          </pre>
        )}
        {push.onPress && (
          <div className="flex items-center gap-2.5">
            <Button variant="outline" disabled={busy} onClick={push.onPress}>{push.label}</Button>
            {push.hooks && <span role="status" className="text-xs text-muted-foreground">{push.hooks}</span>}
          </div>
        )}
        {answer.on === "push" && <Answer answer={answer} />}
      </Part>
      {commit.candidate && <CandidateDetail key={commit.candidate.key} candidate={commit.candidate} title="Staged" />}
    </>
  );
}

export function CompareRows({ compare }: { compare: ReturnType<typeof useCompare> }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-72">
          <Picker label="Copy of the repo" placeholder="Copy of the repo" value={compare.root} onChange={compare.onRoot}
            groups={[{ label: "Copies of the repo", rows: compare.checkouts }]} />
        </div>
        <div className="w-72">
          <Picker searchable label="Compare with a branch" placeholder="Compare with a branch" value={compare.typed} onChange={compare.onBranch}
            groups={[{ label: "Branches", rows: compare.branches }]} />
        </div>
        <form className="flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); compare.onRead(); }}>
          <Input aria-label="Branch, tag or commit" className="w-72 font-mono text-xs" value={compare.typed}
            onChange={(event) => compare.onTyped(event.target.value)} />
          <Button type="submit" variant="outline">Compare</Button>
        </form>
      </div>
      <Said problem={compare.problem} sentence={compare.sentence} />
      {compare.candidate && <CandidateDetail key={compare.candidate.key} candidate={compare.candidate} title="Committed here" />}
    </>
  );
}
