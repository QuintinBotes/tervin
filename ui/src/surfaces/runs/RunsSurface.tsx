/**
 * History's Runs view. Drawn by `design/tervin/Runs.tsx`, which Tailwind reads; the three
 * empty states stay here, where `components/empty.dom.test.tsx` reads them.
 */

import { Empty } from "../../design/tervin/Empty";
import { RunsView } from "../../design/tervin/Runs";
import { useRuns } from "./useRuns";
import { t } from "../../lib/strings";

export function RunsSurface() {
  const runs = useRuns();
  return (
    <RunsView
      runs={runs}
      problem={runs.problem && (
        <div data-testid="runs-unreadable">
          <Empty absent={t("runs.theRunsCouldNotBe")} route={{ kind: "control", label: t("runs.readRunsAgain"), onPress: runs.reload }}>
            <p className="m-0 text-xs text-muted-foreground">{runs.problem}</p>
          </Empty>
        </div>
      )}
      empty={!runs.reading && !runs.problem && runs.rows.length === 0 && (
        <div data-testid="runs-empty">
          <Empty absent={t("runs.noRunsMatchThisPage")} route={runs.hasFilter
            ? { kind: "control", label: t("runs.showNewestRuns"), onPress: runs.reset }
            : { kind: "chord", action: "tab.new", otherwise: t("runs.newTabInTheCommand"), does: t("runs.opensAShellItsFinished") }} />
        </div>
      )}
      traceProblem={runs.traceProblem && (
        <div data-testid="runs-trace-unreadable">
          <Empty absent={t("runs.theTraceCouldNotBe")} route={{ kind: "control", label: t("runs.readTraceAgain"), onPress: runs.retryTrace }}>
            <p className="m-0 text-xs text-muted-foreground">{runs.traceProblem}</p>
          </Empty>
        </div>
      )}
    />
  );
}
