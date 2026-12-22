/**
 * Review's checks, per the stack (spec 026 US3). Presentational: every word comes from
 * `useCheck()`, and this is here because Tailwind reads this folder.
 */

import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";
import type { useCheck } from "@/surfaces/review/useCheck";
import { Section } from "./ReviewGit";

const PRE = "m-0 max-h-64 overflow-auto rounded border bg-muted px-2 py-1 font-mono text-xs whitespace-pre";

export function ChecksSection({ check, onPartner }: {
  check: ReturnType<typeof useCheck>;
  onPartner: (() => void) | null;
}) {
  if (!check) return null;
  const { sheet, said } = check;
  return (
    <Section title={t("checks.title")} className="max-h-[60vh]">
      {(check.run || onPartner) && (
        <div className="flex flex-wrap gap-2">
          {check.run && <Button variant="outline" size="sm" onClick={check.run.onPress}>{check.run.label}</Button>}
          {onPartner && <Button variant="outline" size="sm" onClick={onPartner}>{t("partner.review")}</Button>}
        </div>
      )}
      {check.empty && <p className="m-0 text-muted-foreground">{check.empty}</p>}
      {said && <p role="status" className="m-0 [overflow-wrap:anywhere]">{said.line}</p>}
      {said?.text && <pre data-testid="check-text" className={PRE}>{said.text}</pre>}
      {sheet && (
        <div role="group" aria-label={t("checks.run")} data-testid="check-sheet" className="flex flex-col gap-1.5 rounded-lg border px-3 py-2">
          <p className="m-0 text-sm [overflow-wrap:anywhere]">{sheet.sentence}</p>
          <p className="m-0 text-muted-foreground [overflow-wrap:anywhere]">{t("checks.held", { cwd: sheet.cwd })}</p>
          <ul className="m-0 pl-4 font-mono" aria-label={t("checks.files")}>
            {sheet.files.map((file) => <li key={file} className="[overflow-wrap:anywhere]">{file}</li>)}
          </ul>
          <pre data-testid="check-sent" className={PRE}>{sheet.sent}</pre>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={sheet.onRun}>{t("checks.send")}</Button>
            <Button variant="ghost" size="sm" onClick={sheet.onCancel}>{t("checks.cancel")}</Button>
          </div>
        </div>
      )}
    </Section>
  );
}
