/**
 * History: Commands, Runs, Decisions and Prompts (spec 048, T080).
 *
 * The frame, the toolbar, the session cards and the summary are drawn by
 * `design/tervin/History.tsx`, which Tailwind reads; this file holds the wiring and the empty
 * states, which `components/empty.dom.test.tsx` reads out of this file. The Commands rows are
 * still `BlocksPanel`'s, and the host choice is still the Glow `Select`.
 */

import { lazy } from "react";
import { BlocksPanel } from "../../components/BlocksPanel";
import { useWorkspace, type HistoryView } from "../../lib/store";
import { t } from "../../lib/strings";
import { PromptHistory } from "../../components/PromptHistory";
import { Empty } from "../../design/glow/Empty";
import { Select } from "../../design/glow/Select";
import { AboutCard, CommandsToolbar, HistoryFrame, PromptsCard, SessionCard } from "../../design/tervin/History";
import { PromptsAbout } from "./PromptsAbout";
import { useHistory } from "./useHistory";

/**
 * Runs and the Ledger, which were surfaces of their own until spec 048 and are views of
 * this one. Lazy, as they were: each reads the commands it read before (`run_list` and
 * `run_trace`; `ledger_recent` and `ledger_verify`).
 */
const RunsSurface = lazy(() =>
  import("../runs/RunsSurface").then((m) => ({ default: m.RunsSurface })),
);
const LedgerSurface = lazy(() =>
  import("../ledger/LedgerSurface").then((m) => ({ default: m.LedgerSurface })),
);

const VIEWS = (["commands", "runs", "decisions", "prompts"] as const).map((id) => ({
  id,
  label: t(`history.view.${id}`),
}));

/**
 * Which view is showing is in the store, because routes outside this surface open one of
 * them: the palette's rows, and the empty states that name the Ledger.
 */
export function HistorySurface() {
  const view = useWorkspace((s) => s.historyView);
  const show = useWorkspace((s) => s.showHistory);
  return (
    <HistoryFrame views={VIEWS} view={view} onView={(id) => show(id as HistoryView)} label={t("history.view.label")}>
      {view === "runs" ? (
        <RunsSurface />
      ) : view === "decisions" ? (
        <LedgerSurface />
      ) : view === "prompts" ? (
        <PromptsCard>
          <div className="history-list grow"><PromptHistory /></div>
          <PromptsAbout />
        </PromptsCard>
      ) : (
        <HistoryCommands />
      )}
    </HistoryFrame>
  );
}

function HistoryCommands() {
  const history = useHistory();
  return (
    <>
      <CommandsToolbar
        history={history}
        host={history.hostColumn && (
          <Select
            groups={history.hostGroups} value={history.host} onChange={history.setHost}
            placeholder={history.allHosts} label={history.hostLabel} title={history.hostHint}
          />
        )}
      />
      <div className="history-list grow">
        <BlocksPanel
          blocks={history.blocks} failuresOnly={history.failuresOnly}
          hostColumn={history.hostColumn} filtered={history.filtered}
          selectedId={history.selectedId} onSelect={history.onSelect}
          renderRows={(rows) => history.groups.map((group) => (
            <SessionCard key={group.id} group={group}>
              {group.blockIds.map((id) => rows.get(id))}
            </SessionCard>
          ))}
          empty={history.filtered ? (
            <Empty absent="No Blocks match this filter." route={{ kind: "control", label: "Clear filters", onPress: history.clearFilters }}>
              Clear the search box above, or turn off the chips beside it; any one of them can be holding this list empty.
            </Empty>
          ) : (
            <Empty absent="No Blocks yet." route={{ kind: "chord", action: "pane.new", otherwise: "New pane in the command palette", does: "opens a shell, and each command you run in it becomes a Block. That needs shell integration: Settings → Shell integration shows the one line it adds." }} />
          )}
        />
      </div>
      <AboutCard
        history={history}
        nothing={
          <div className="empty" data-testid="history-summary-empty">
            Nothing to summarise yet. Once commands have run this counts them, the failures
            among them, how much output was kept, and the five slowest. They appear in the list
            beside this, which says how to get the first one.
          </div>
        }
      />
    </>
  );
}
