/**
 * Review's Commit graph and Blame (spec 013 US3).
 *
 * **Presentational**: every word and action comes from `surfaces/review/useGitHistory.ts`.
 * The design draws neither page; both are composed from what it does draw.
 */

import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { useBlame, useGraph } from "@/surfaces/review/useGitHistory";
import type { LaneRow } from "@/lib/graphLanes";
import { Picker } from "./Picker";
import { t } from "@/lib/strings";

type Graph = ReturnType<typeof useGraph>;
type Blame = ReturnType<typeof useBlame>;

/** One git view: its header, and a body that scrolls. */
export function GitPage({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      {header}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4 text-sm select-text">
        {children}
      </div>
    </div>
  );
}

/** What a view has to say of itself: that it could not be read, or what it holds. */
export function Said({ problem, sentence }: { problem: string | null; sentence: string | null }) {
  return (
    <>
      {problem && <p role="alert" className="m-0 text-xs text-destructive">{problem}</p>}
      {sentence && <p className="m-0 text-xs text-muted-foreground">{sentence}</p>}
    </>
  );
}

// The row's height and a lane's width, which the lines between two rows have to meet at.
const ROW = 32;
const LANE = 14;

/** One row's lines. Told apart by where they run, never by colour. */
function Lanes({ lanes }: { lanes: LaneRow }) {
  const x = (lane: number) => lane * LANE + LANE / 2;
  return (
    <svg aria-hidden width={lanes.width * LANE} height={ROW} className="flex-none text-muted-foreground">
      {lanes.lines.map((line, i) => (
        <line
          key={i}
          x1={x(line.from)} y1={line.half === "upper" ? 0 : ROW / 2}
          x2={x(line.to)} y2={line.half === "upper" ? ROW / 2 : ROW}
          stroke="currentColor" strokeWidth={1.5}
        />
      ))}
      <circle cx={x(lanes.lane)} cy={ROW / 2} r={4} fill="currentColor" className="text-foreground" />
    </svg>
  );
}

function Record({ words, run }: { words: string; run: { label: string; onPress: () => void } | null }) {
  return (
    <>
      <span className="min-w-0 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground" title={words}>{words}</span>
      {run && <Button variant="outline" size="xs" onClick={run.onPress}>{run.label}</Button>}
    </>
  );
}

export function GraphRows({ graph }: { graph: Graph }) {
  return (
    <>
      <Said problem={graph.problem} sentence={graph.sentence} />
      {graph.beyond.map((line) => <p key={line} className="m-0 text-xs text-muted-foreground">{line}</p>)}
      <ol className="m-0 flex list-none flex-col p-0">
        {graph.rows.map((row) => (
          <li key={row.sha} data-testid="graph-row" className="flex h-8 min-w-0 items-center gap-2.5">
            <Lanes lanes={row.lanes} />
            {row.labels.map((label) => (
              <span key={label} className="flex-none rounded-md border bg-muted px-1.5 text-xs font-medium">{label}</span>
            ))}
            <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" title={row.subject}>{row.subject}</span>
            <Record words={row.words} run={row.run} />
            <span className="flex-none text-xs text-muted-foreground">{row.by}</span>
            <span className="flex-none font-mono text-xs text-muted-foreground">{row.short}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

export function BlameRows({ blame }: { blame: Blame }) {
  const field = useId();
  return (
    <>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => { event.preventDefault(); blame.onRead(); }}
      >
        <div className="w-72">
          <Picker label={t("reviewHistory.checkout")} placeholder={t("reviewHistory.checkout")} value={blame.root} onChange={blame.onRoot}
            groups={[{ label: t("reviewHistory.checkouts"), rows: blame.checkouts }]} />
        </div>
        <label htmlFor={field} className="sr-only">{t("reviewHistory.file")}</label>
        <Input id={field} className="w-96 font-mono" placeholder="src/main.rs" value={blame.typed}
          onChange={(event) => blame.onTyped(event.target.value)} />
        <Button type="submit" variant="outline">{t("reviewHistory.read")}</Button>
      </form>
      <Said problem={blame.problem} sentence={blame.sentence} />
      <div className="flex flex-col">
        {blame.rows.map((row) => (
          <div key={row.start} data-testid="blame-row" className="grid grid-cols-[18rem_minmax(0,1fr)] border-t">
            <div className="flex min-w-0 flex-col items-start gap-0.5 py-1 pr-3">
              <span className="w-full overflow-hidden text-xs text-ellipsis whitespace-nowrap" title={row.subject}>{row.subject}</span>
              <span className="text-xs text-muted-foreground">{row.by} · <span className="font-mono">{row.sha}</span></span>
              <Record words={row.words} run={row.run} />
            </div>
            <div className="min-w-0 overflow-x-auto bg-terminal py-1 font-mono text-[13px] leading-[1.6] text-terminal-foreground">
              {row.lines.map((line, i) => (
                <div key={i} className="grid w-max min-w-full grid-cols-[56px_minmax(0,1fr)] whitespace-pre">
                  <span className="pr-2.5 text-right text-terminal-muted">{row.start + i}</span>
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
