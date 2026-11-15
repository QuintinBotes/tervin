/**
 * History's Runs view. Drawn by `design/tervin/Runs.tsx`, which Tailwind reads; the three
 * empty states stay here, where `components/empty.dom.test.tsx` reads them.
 */

import { Empty } from "../../design/tervin/Empty";
import { RunsView } from "../../design/tervin/Runs";
import { useRuns } from "./useRuns";

export function RunsSurface() {
  const runs = useRuns();
  return (
    <RunsView
      runs={runs}
      problem={runs.problem && (
        <div data-testid="runs-unreadable">
          <Empty absent="The runs could not be read" route={{ kind: "control", label: "Read runs again", onPress: runs.reload }}>
            <p className="m-0 text-xs text-muted-foreground">{runs.problem}</p>
          </Empty>
        </div>
      )}
      empty={!runs.reading && !runs.problem && runs.rows.length === 0 && (
        <div data-testid="runs-empty">
          <Empty absent="No runs match this page" route={runs.hasFilter
            ? { kind: "control", label: "Show newest runs", onPress: runs.reset }
            : { kind: "chord", action: "pane.new", otherwise: "New pane in the command palette", does: "opens a shell; its finished commands appear here." }} />
        </div>
      )}
      traceProblem={runs.traceProblem && (
        <div data-testid="runs-trace-unreadable">
          <Empty absent="The trace could not be read" route={{ kind: "control", label: "Read trace again", onPress: runs.retryTrace }}>
            <p className="m-0 text-xs text-muted-foreground">{runs.traceProblem}</p>
          </Empty>
        </div>
      )}
    />
  );
}
