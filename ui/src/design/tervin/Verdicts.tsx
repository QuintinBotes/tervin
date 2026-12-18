/**
 * History's list of verdicts (spec 011 T005), under the Decisions view's ledger.
 *
 * **Presentational.** Every word comes from `useVerdicts()` in `surfaces/history`; this lives
 * here because Tailwind reads this folder and not that one.
 */

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { t } from "@/lib/strings";
import type { useVerdicts } from "@/surfaces/history/useVerdicts";

const TONE = { approve: "text-success", send_back: "text-muted-foreground", reject: "text-destructive" } as const;

export function VerdictsView({ verdicts }: { verdicts: ReturnType<typeof useVerdicts> }) {
  return (
    <section data-testid="verdicts" aria-label={t("verdicts.title")} className="flex min-w-0 flex-col gap-2">
      <h2 className="m-0 text-sm font-medium">{t("verdicts.title")}</h2>
      <p className="m-0 text-xs text-muted-foreground" role={verdicts.state === "reading" ? "status" : undefined}>
        {verdicts.sentence}
      </p>
      {verdicts.notes?.map((note) => (
        <p key={note} className="m-0 text-xs text-muted-foreground">{note}</p>
      ))}
      {verdicts.state === "read" && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={verdicts.query}
              onChange={(event) => verdicts.onQuery(event.target.value)}
              placeholder={t("verdicts.search.placeholder")}
              aria-label={t("verdicts.search")}
              spellCheck={false}
              autoComplete="off"
              className="h-8 max-w-[40ch] flex-[1_1_220px]"
            />
            {verdicts.count && <span className="text-xs text-muted-foreground">{verdicts.count}</span>}
          </div>
          {verdicts.noMatch && <p className="m-0 text-sm">{verdicts.noMatch}</p>}
          {verdicts.rows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table aria-label={t("verdicts.title")} className="w-full border-collapse text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    {(["task", "outcome", "note", "who", "when"] as const).map((column) => (
                      <th key={column} className="border-b px-3 py-2 font-medium whitespace-nowrap">{t(`verdicts.column.${column}`)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {verdicts.rows.map((row) => (
                    <tr key={row.id} data-testid="verdict-row" className="border-b last:border-b-0">
                      <td className="px-3 py-2 align-top">
                        <span className="font-mono text-xs text-muted-foreground">{row.task}</span>{" "}
                        <span>{row.title}</span>
                      </td>
                      <td className={cn("px-3 py-2 align-top whitespace-nowrap", TONE[row.verdict])}>{row.outcome}</td>
                      <td className={cn("px-3 py-2 align-top", row.note === null && "text-muted-foreground")}>
                        {row.note ?? t("verdicts.note.none")}
                      </td>
                      <td className="px-3 py-2 align-top whitespace-nowrap">{row.who}</td>
                      <td className="px-3 py-2 text-right align-top font-mono text-xs whitespace-nowrap text-muted-foreground tabular-nums" title={row.at}>
                        {row.when}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
