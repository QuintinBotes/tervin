/**
 * The requests Tervin made since it was opened (#1019), newest first.
 *
 * **Presentational**, as `Diagnostics.tsx` is: `useRequests()` in `surfaces/diagnostics` owns the
 * words, the filter and the presses.
 */

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { t } from "@/lib/strings";
import type { useRequests } from "@/surfaces/diagnostics/useRequests";

const SENTENCE = "m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]";
const COLUMNS = ["when", "what", "where", "ended", "sent", "received"] as const;
/** The filter's word for no filter. No feature has it: theirs are the host's own fixed words. */
const ALL = "all";

export function RequestsCard({ requests }: { requests: ReturnType<typeof useRequests> }) {
  const card = useRef<HTMLElement>(null);
  const { wanted, shown } = requests;
  useEffect(() => {
    if (!wanted) return;
    card.current?.scrollIntoView({ block: "start" });
    card.current?.focus({ preventScroll: true });
    shown();
  }, [wanted, shown]);

  const names = Object.fromEntries([
    [ALL, t("diagnostics.requests.all")],
    ...requests.features.map((f) => [f.feature, f.label]),
  ]) as Record<string, string>;

  return (
    <section ref={card} tabIndex={-1} data-testid="diagnostics-requests" aria-label={t("diagnostics.requests")}
      className="flex min-w-0 flex-none flex-col gap-3 rounded-xl border bg-card px-4 py-3 text-sm outline-none">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex min-w-60 flex-1 flex-col gap-1">
          <h2 className="m-0 text-sm font-semibold">{t("diagnostics.requests")}</h2>
          <p className={SENTENCE}>{t("diagnostics.requests.line")}</p>
          <p className={SENTENCE}>{t("diagnostics.requests.unseen")}</p>
        </div>
        <Select value={requests.feature ?? ALL} items={names}
          onValueChange={(next) => requests.choose(next === null || next === ALL ? null : next)}>
          <SelectTrigger aria-label={t("diagnostics.requests.filter")} className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(names).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={requests.refresh}>{t("diagnostics.requests.refresh")}</Button>
        {requests.rows.length > 0 && (
          <Button variant="outline" size="sm" onClick={() => void requests.copy()}>{t("diagnostics.requests.copy")}</Button>
        )}
      </div>
      {requests.said && <p className={SENTENCE} role="status">{requests.said}</p>}
      {requests.problem !== null ? (
        <p className={SENTENCE}>{t("diagnostics.requests.unread", { detail: requests.problem })}</p>
      ) : requests.rows.length === 0 ? (
        <p className={SENTENCE}>{requests.reading ? t("diagnostics.requests.reading") : t("diagnostics.requests.none")}</p>
      ) : (
        // Focusable, so that the arrow keys scroll it.
        <div role="region" tabIndex={0} aria-label={t("diagnostics.requests.table")} className="max-h-80 overflow-auto rounded-md border">
          <table aria-label={t("diagnostics.requests")} className="w-full border-collapse text-xs">
            <thead>
              <tr>
                {COLUMNS.map((column) => (
                  <th key={column} scope="col" className="px-3 py-1.5 text-left font-medium whitespace-nowrap text-muted-foreground">
                    {t(`diagnostics.requests.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {requests.rows.map((row) => (
                <tr key={row.key} data-testid="request-row" className="border-t align-top">
                  <td className="px-3 py-1.5 whitespace-nowrap text-muted-foreground tabular-nums">{row.when}</td>
                  <td className="px-3 py-1.5">{row.what}</td>
                  <td className="px-3 py-1.5 font-mono [overflow-wrap:anywhere]">{row.where}</td>
                  <td className="px-3 py-1.5">{row.ended}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{row.sent}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">{row.received}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {requests.more && <p className={SENTENCE}>{requests.more}</p>}
      {requests.gone.map((line) => <p key={line} className={SENTENCE} data-testid="requests-gone">{line}</p>)}
    </section>
  );
}
