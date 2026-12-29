/**
 * Diagnostics: who holds the panes, the file index, the tool versions, the background work
 * and what is known about the project, above the event log and the diagnostics dock (spec 048, T081).
 *
 * **Presentational.** Every word and every action comes from `useStatus()` and `useDebug()`
 * in `surfaces/diagnostics`; this lives here because Tailwind reads this folder and not that
 * one. The event log and the dock are drawn inside this frame by `DebugSurface`.
 */

import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/strings";
import type { useKnowledge } from "@/surfaces/diagnostics/useKnowledge";
import type { useRequests } from "@/surfaces/diagnostics/useRequests";
import type { useTextSearch } from "@/surfaces/diagnostics/useTextSearch";
import type { useStatus } from "@/surfaces/diagnostics/useStatus";
import { KnowledgeCard, TextSearchCard } from "./Knowledge";
import { PageHeader } from "./PageHeader";
import { RequestsCard } from "./Requests";
import { StateGlyph, type GlyphState } from "./StateGlyph";

type Status = ReturnType<typeof useStatus>;

const TASK_GLYPH: Record<string, GlyphState> = {
  running: "running",
  succeeded: "finished",
  failed: "failed",
  cancelled: "cancelled",
};

function StatusCard({ title, action, children, testId }: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  testId: string;
}) {
  return (
    <section data-testid={testId} aria-label={title} className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
      <div className="flex items-center gap-2">
        <h2 className="m-0 flex-1 text-sm font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const SENTENCE = "m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]";

export function DiagnosticsFrame({ status, knowledge, search, requests, children }: {
  status: Status;
  knowledge: ReturnType<typeof useKnowledge>;
  search: ReturnType<typeof useTextSearch>;
  requests: ReturnType<typeof useRequests>;
  children: ReactNode;
}) {
  return (
    <div className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground" data-testid="debug-surface">
      <PageHeader title={t("diagnostics.diagnostics")} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4">
        <div className="grid flex-none grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-3">
          <StatusCard title={t("diagnostics.daemon")} testId="diagnostics-daemon">
            {status.daemon === null ? (
              <p className={SENTENCE}>{t("diagnostics.daemon.pending")}</p>
            ) : (
              <>
                {status.daemon.state && <StateGlyph state={status.daemon.state} />}
                <p className={SENTENCE}>{status.daemon.sentence}</p>
                {status.orphans && <p className={SENTENCE}>{status.orphans}</p>}
              </>
            )}
          </StatusCard>

          <StatusCard title={t("diagnostics.renderer")} testId="diagnostics-renderer">
            <p className="m-0 font-mono text-xs">{status.renderer.name}</p>
            {status.renderer.fellBack && <p className={SENTENCE}>{status.renderer.fellBack}</p>}
            <p className={SENTENCE}>{status.renderer.frames}</p>
            <p className={SENTENCE}>{status.renderer.panes}</p>
          </StatusCard>

          <StatusCard
            title={t("diagnostics.index")}
            testId="diagnostics-index"
            action={<Button variant="outline" size="sm" onClick={status.rebuild}>{t("diagnostics.index.rebuild")}</Button>}
          >
            <p className={SENTENCE}>{status.index.sentence}</p>
            {status.index.truncated && (
              <p className="m-0 inline-flex items-center gap-1.5 text-xs">
                <CircleAlert aria-hidden className="size-3.5 flex-none" />
                {status.index.truncated}
              </p>
            )}
            {status.rebuilding && <p className={SENTENCE} role="status">{t("diagnostics.index.rebuilding")}</p>}
          </StatusCard>

          <StatusCard title={t("diagnostics.tools")} testId="diagnostics-tools">
            {status.tools.sentence && <p className={SENTENCE}>{status.tools.sentence}</p>}
            {status.tools.rows.map(({ name, version }) => (
              <div key={name} className="flex flex-col gap-0.5">
                <div className="flex items-center gap-2">
                  <span className="w-12 flex-none font-mono text-xs">{name}</span>
                  {version.state === "version" ? (
                    <span className="font-mono text-xs" title={version.note}>{version.text}</span>
                  ) : (
                    <span className="text-xs"><StateGlyph state={version.state === "not_installed" ? "notFound" : "couldNotCheck"} /></span>
                  )}
                </div>
                {version.state !== "version" && <p className={SENTENCE}>{version.reason}</p>}
              </div>
            ))}
          </StatusCard>

          <StatusCard
            title={t("diagnostics.tasks")}
            testId="diagnostics-tasks"
            action={status.running && <span className="text-xs text-muted-foreground tabular-nums" data-testid="diagnostics-tasks-running">{status.running}</span>}
          >
            {status.tasks.length === 0 && <p className={SENTENCE}>{t("diagnostics.tasks.none")}</p>}
            {status.tasks.map((task) => (
              <div key={task.id} className="flex flex-col gap-0.5" data-testid="diagnostics-task">
                <div className="flex items-center gap-2 text-xs">
                  <span className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" title={task.title}>{task.title}</span>
                  {/* The source's own count and its own word for what it counted; never a bar. */}
                  {task.progress && <span className="flex-none text-muted-foreground tabular-nums">{task.progress}</span>}
                  <span className="flex-none">
                    {TASK_GLYPH[task.state] ? <StateGlyph state={TASK_GLYPH[task.state]!} /> : task.state}
                  </span>
                </div>
                {task.detail && <p className={SENTENCE}>{task.detail}</p>}
              </div>
            ))}
          </StatusCard>
        </div>
        {/* Keyed by project, so a draft typed for one is never submitted to the next. */}
        <TextSearchCard key={`search:${search.project ?? ""}`} search={search} />
        <KnowledgeCard key={`notes:${knowledge.project ?? ""}`} knowledge={knowledge} />
        <RequestsCard requests={requests} />
        <div className="flex min-h-112 flex-1 flex-col">{children}</div>
      </div>
    </div>
  );
}
