/**
 * An arena's judge as Review draws it (spec 031 US4): the sheet that is consented to, and each
 * opinion under its author. Presentational: every word comes from `useJudge()`.
 */

import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";
import type { useJudge } from "@/surfaces/review/useJudge";
import { Picker } from "./Picker";

const PRE = "m-0 max-h-64 overflow-auto rounded border bg-muted px-2 py-1 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap";

export function JudgePanel({ judge }: { judge: NonNullable<ReturnType<typeof useJudge>> }) {
  const { ask, sheet, said, problem, opinions } = judge;
  return (
    <div className="flex flex-col items-start gap-2 text-xs empty:hidden">
      {ask && <Button variant="outline" size="sm" onClick={ask.onPress}>{ask.label}</Button>}
      {said && <p role="status" className="m-0">{said}</p>}
      {problem && <p role="alert" className="m-0 [overflow-wrap:anywhere] text-destructive">{problem}</p>}
      {sheet && (
        <div role="group" aria-label={t("judge.title")} data-testid="judge-sheet" className="flex w-full flex-col gap-1.5 rounded-lg border px-3 py-2">
          {sheet.lines.map((line) => <p key={line} className="m-0 [overflow-wrap:anywhere]">{line}</p>)}
          <div className="max-w-md"><Picker {...sheet.picker} /></div>
          <ul aria-label={t("judge.lanes")} className="m-0 flex list-none flex-col gap-1 p-0">
            {sheet.lanes.map((lane) => <li key={lane.letter} className="[overflow-wrap:anywhere]">{lane.line}</li>)}
          </ul>
          <p className="m-0 text-muted-foreground">{t("judge.sent")}</p>
          <pre data-testid="judge-prompt" className={PRE}>{sheet.prompt}</pre>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={sheet.onSend}>{t("judge.send")}</Button>
            <Button variant="ghost" size="sm" onClick={sheet.onCancel}>{t("judge.cancel")}</Button>
          </div>
        </div>
      )}
      {opinions.map((opinion) => (
        <article key={opinion.id} aria-label={opinion.by} data-testid="judge-opinion" className="flex w-full flex-col gap-1 rounded-lg border px-3 py-2">
          <p className="m-0 font-medium [overflow-wrap:anywhere]">{opinion.by}</p>
          <p className="m-0 text-muted-foreground [overflow-wrap:anywhere]">{opinion.shown}</p>
          {opinion.moved.map((line) => <p key={line} className="m-0">{line}</p>)}
          {opinion.answer && <pre className={PRE}>{opinion.answer}</pre>}
          {opinion.problem && <p className="m-0 [overflow-wrap:anywhere]">{opinion.problem}</p>}
        </article>
      ))}
    </div>
  );
}
