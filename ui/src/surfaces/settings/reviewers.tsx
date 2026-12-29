/**
 * Reviewers (spec 043 US2): the programs and MCP tools `reviewers.toml` names, listed as read. Tervin never
 * writes the file, so there is no editor here: a reviewer is a command the person declares.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError } from "../../lib/store";
import { t } from "../../lib/strings";

export function ReviewersSection() {
  const [list, setList] = useState<api.ReviewerList | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    api.reviewerList().then(setList, (e: unknown) => setProblem(describeError(e)));
  }, []);
  const said = problem ?? list?.problem ?? null;
  return (
    <div data-testid="settings-reviewers" className="tv flex min-w-0 flex-col gap-2 text-sm select-text">
      {list && <p className="m-0 text-xs text-muted-foreground">{t("reviewers.readFromTervinNeverWrites", { file: list.file })}</p>}
      {said && <p role="alert" className="m-0 text-xs text-destructive">{said}</p>}
      {list && !said && list.reviewers.length + list.tools.length === 0 && (
        <p className="m-0 text-xs text-muted-foreground">{t("reviewers.itNamesNoReviewer")}</p>
      )}
      {list?.reviewers.map((r) => (
        <div key={r.name} className="flex flex-wrap items-baseline gap-2">
          <span className="font-medium">{r.name}</span>
          <code className="font-mono text-xs [overflow-wrap:anywhere]">{r.command.join(" ")}</code>
        </div>
      ))}
      {list?.tools.map((r) => (
        <div key={r.name} className="flex flex-wrap items-baseline gap-2">
          <span className="font-medium">{r.name}</span>
          <code className="font-mono text-xs [overflow-wrap:anywhere]">{r.tool}</code>
          <span className="text-xs text-muted-foreground">{t("reviewers.anMcpToolCalledBy")}</span>
        </div>
      ))}
    </div>
  );
}
