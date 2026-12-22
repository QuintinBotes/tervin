/**
 * History: Commands, Runs, Decisions and Prompts (spec 048, T080).
 *
 * The frame, the toolbar, the session cards and the summary are drawn by
 * `design/tervin/History.tsx`, which Tailwind reads; this file holds the wiring and the empty
 * states, which `components/empty.dom.test.tsx` reads out of this file. The Commands rows are
 * `BlocksPanel`'s, drawn on the same tokens.
 */

import { lazy } from "react";
import { BlocksPanel } from "../../components/BlocksPanel";
import { useWorkspace, type HistoryView } from "../../lib/store";
import { t } from "../../lib/strings";
import { PromptHistory } from "../../components/PromptHistory";
import { Empty } from "../../design/tervin/Empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../components/ui/select";
import { AboutCard, CommandsToolbar, HistoryFrame, PromptsCard, SessionCard } from "../../design/tervin/History";
import { PromptsAbout } from "./PromptsAbout";
import { useHistory } from "./useHistory";
import { useVerdicts } from "./useVerdicts";
import { VerdictsView } from "../../design/tervin/Verdicts";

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

/** The list's own region: one row that fills it, so the panel inside scrolls and this does not. */
const LIST = "grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)]";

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
        <>
          <LedgerSurface />
          <HistoryVerdicts />
        </>
      ) : view === "prompts" ? (
        <PromptsCard>
          <div className={LIST}><PromptHistory /></div>
          <PromptsAbout />
        </PromptsCard>
      ) : (
        <HistoryCommands />
      )}
    </HistoryFrame>
  );
}

/** The open project's verdicts, under the ledger: the decisions people made, beside what ran (011 T005). */
function HistoryVerdicts() {
  return <VerdictsView verdicts={useVerdicts()} />;
}

function HistoryCommands() {
  const history = useHistory();
  return (
    <>
      <CommandsToolbar
        history={history}
        host={history.hostColumn && (
          <Select value={history.host} onValueChange={(next) => history.setHost(String(next ?? ""))}>
            <SelectTrigger size="sm" aria-label={history.hostLabel} title={history.hostHint}>
              <SelectValue placeholder={history.allHosts} />
            </SelectTrigger>
            <SelectContent>
              {history.hostGroups[0]!.rows.map((row) => (
                <SelectItem key={row.id} value={row.id}>{row.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      />
      <div className={LIST}>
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
            <Empty absent="No Blocks yet." route={{ kind: "chord", action: "tab.new", otherwise: "New tab in the command palette", does: "opens a shell, and each command you run in it becomes a Block. That needs shell integration: Settings → Shell integration shows the one line it adds." }} />
          )}
        />
      </div>
      <AboutCard
        history={history}
        nothing={
          <div data-slot="empty" className="max-w-[62ch] p-0 text-sm text-muted-foreground" data-testid="history-summary-empty">
            Nothing to summarise yet. Once commands have run this counts them, the failures
            among them, how much output was kept, and the five slowest. They appear in the list
            beside this, which says how to get the first one.
          </div>
        }
      />
    </>
  );
}
