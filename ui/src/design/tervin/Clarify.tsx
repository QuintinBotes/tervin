/**
 * Clarify as a spec-kit feature draws it (spec 032 US4): the ask, and the sheet that is consented
 * to. Presentational: every word comes from `useClarify()`.
 */

import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";
import type { useClarify } from "@/surfaces/specs/useClarify";
import { Picker } from "./Picker";

export function ClarifyPanel({ clarify }: { clarify: ReturnType<typeof useClarify> }) {
  const { ask, said, problem, sheet } = clarify;
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 text-xs">
      {ask && <Button variant="outline" onClick={ask}>{t("clarify.ask")}</Button>}
      {said && <p role="status" className="m-0">{said}</p>}
      {problem && <p role="alert" className="m-0 [overflow-wrap:anywhere] text-destructive">{problem}</p>}
      {sheet && (
        <div role="group" aria-label={t("clarify.ask")} data-testid="clarify-sheet" className="flex w-full min-w-0 flex-col gap-1.5 rounded-lg border px-3 py-2">
          {sheet.lines.map((line) => <p key={line} className="m-0 [overflow-wrap:anywhere]">{line}</p>)}
          <div className="max-w-md"><Picker {...sheet.picker} /></div>
          <p className="m-0 text-muted-foreground">{t("clarify.sent")}</p>
          <pre data-testid="clarify-prompt" className="m-0 max-h-64 overflow-auto rounded border bg-muted px-2 py-1 font-mono text-xs [overflow-wrap:anywhere] whitespace-pre-wrap">{sheet.prompt}</pre>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={sheet.onSend}>{t("clarify.send")}</Button>
            <Button variant="ghost" size="sm" onClick={sheet.onCancel}>{t("clarify.cancel")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
