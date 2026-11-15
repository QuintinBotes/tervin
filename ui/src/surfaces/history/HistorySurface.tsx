import { lazy } from "react";
import { BlocksPanel } from "../../components/BlocksPanel";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { useWorkspace, type HistoryView } from "../../lib/store";
import { t } from "../../lib/strings";
import { PromptHistory } from "../../components/PromptHistory";
import { Button } from "../../design/glow/Button";
import { Chip } from "../../design/glow/Chip";
import { Empty } from "../../design/glow/Empty";
import { Field } from "../../design/glow/Field";
import { Panel } from "../../design/glow/Panel";
import { Pill } from "../../design/glow/Pill";
import { Select } from "../../design/glow/Select";
import { PromptsAbout } from "./PromptsAbout";
import { useHistory } from "./useHistory";

/**
 * Runs and the Ledger, which were surfaces of their own until spec 048 and are views of
 * this one. Lazy, as they were, and unchanged: each reads the commands it read before
 * (`run_list` and `run_trace`; `ledger_recent` and `ledger_verify`).
 */
const RunsSurface = lazy(() =>
  import("../runs/RunsSurface").then((m) => ({ default: m.RunsSurface })),
);
const LedgerSurface = lazy(() =>
  import("../ledger/LedgerSurface").then((m) => ({ default: m.LedgerSurface })),
);

/** The three views the tabs name. Prompt search is the fourth and opens from the palette. */
const VIEWS = ["commands", "runs", "decisions"] as const;

/**
 * History: what ran, what was launched, and what was decided, in one place.
 *
 * Which view is showing is in the store, because routes outside this surface open one of
 * them: the palette's rows, and the empty states that used to name the Ledger.
 */
export function HistorySurface() {
  const view = useWorkspace((s) => s.historyView);
  const show = useWorkspace((s) => s.showHistory);
  return (
    <div className="col grow" style={{ minWidth: 0, minHeight: 0, gap: "var(--sp-4)" }}>
      <Tabs value={view} onValueChange={(next) => show(next as HistoryView)} style={{ flex: "none" }}>
        <TabsList className="tv" aria-label={t("history.view.label")}>
          {VIEWS.map((id) => (
            <TabsTrigger key={id} value={id}>
              {t(`history.view.${id}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {view === "runs" ? (
        <RunsSurface />
      ) : view === "decisions" ? (
        <LedgerSurface />
      ) : (
        <HistoryCommands prompts={view === "prompts"} />
      )}
    </div>
  );
}

function HistoryCommands({ prompts }: { prompts: boolean }) {
  const history = useHistory();
  return (
    <div className="history-surface col grow">
      <div className="history-heading row">
        <div className="grow">
          <div className="label">history</div>
          <h1 className="surface-title">{history.title}</h1>
          <p className="surface-line">{history.line}</p>
        </div>
      </div>
      {prompts ? (
        <Panel className="history-prompts col grow">
          <div className="history-list grow"><PromptHistory /></div>
          <PromptsAbout />
        </Panel>
      ) : (
        <>
          <div className="history-controls row" role="group" aria-label={history.controlsLabel}>
            <div className="history-search col">
              <Field
                kind="text" label={history.searchLabel} value={history.query}
                onChange={history.setQuery} placeholder={history.searchPlaceholder}
                spellCheck={false} autoComplete="off" testId="history-search"
              />
            </div>
            {history.chips.map((chip) => (
              <Chip
                key={chip.id} kind="filter" label={chip.label} badge={chip.count}
                title={chip.hint} selected={chip.selected} onPress={chip.onPress}
              />
            ))}
            {history.hostColumn && (
              <Select
                groups={history.hostGroups} value={history.host} onChange={history.setHost}
                placeholder={history.allHosts} label={history.hostLabel} title={history.hostHint}
              />
            )}
            <span className="meta tabular truncate" data-testid="history-count">{history.count}</span>
            {history.detailNote && (
              <span className="meta truncate" data-testid="history-detail-where">{history.detailNote}</span>
            )}
          </div>
          <div className="history-list grow">
            <BlocksPanel
              blocks={history.blocks} failuresOnly={history.failuresOnly}
              hostColumn={history.hostColumn} filtered={history.filtered}
              selectedId={history.selectedId} onSelect={history.onSelect}
              renderRows={(rows) => history.groups.map((group) => (
                <Panel key={group.id} className="history-session">
                  <div className="history-session-heading row" data-testid="history-session" title={group.hint}>
                    <span className="label">{group.day}</span>
                    <span className="meta tabular dim" data-testid="history-session-range">{group.range}</span>
                    <span className="mono meta dim truncate grow" title={group.name}>{group.name}</span>
                    <span className="meta tabular dim">{group.count}</span>
                  </div>
                  {group.blockIds.map((id) => rows.get(id))}
                </Panel>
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
          <Panel className="history-about col">
            {/* `expanded` and `controls` together, which is what `Button`'s own note
                requires: `aria-expanded` without the id of what it expands is a claim a
                reader cannot follow, and this one has a whole summary behind it. */}
            <Button
              variant="ghost" size="inline" expanded={history.aboutOpen}
              controls="history-about-body"
              testId="history-about" title={history.aboutTitle} onClick={history.toggleAbout}
            >
              <span aria-hidden="true">{history.aboutGlyph}</span>
              <span className="label">About these results</span>
            </Button>
            <div id="history-about-body" hidden={history.aboutHidden} className="history-about-body">
              {history.summaryEmpty ? (
                <div className="empty" data-testid="history-summary-empty">
                  Nothing to summarise yet. Once commands have run this counts them, the
                  failures among them, how much output was kept, and the five slowest. They
                  appear in the list beside this, which says how to get the first one.
                </div>
              ) : (
                <>
                  <dl className="fact-list">
                    {history.facts.map((fact) => (
                      <div key={fact.label} title={fact.hint}>
                        <dt>{fact.label}</dt>
                        <dd><span className={fact.className}>{fact.value}</span></dd>
                      </div>
                    ))}
                  </dl>
                  {history.hasSlowest && (
                    <div className="history-slowest">
                      <div className="label">Slowest here</div>
                      {history.slowest.map((block) => (
                        <div key={block.id} className="row">
                          <Pill state={block.state} label={block.status} />
                          <span className="mono meta truncate grow" title={block.command}>{block.command}</span>
                          <span className="meta tabular">{block.duration}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="meta history-about-notes">
                    Search runs over command text <em>and</em> output. A shell's history holds
                    only what you typed, so the flag that fixed a build six months ago is
                    findable here and nowhere else.
                    <div>{history.notes}</div>
                  </div>
                </>
              )}
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
