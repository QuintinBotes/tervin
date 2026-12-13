import type { ReactNode } from "react";
import { Empty } from "../../design/tervin/Empty";
import { PageHeader } from "../../design/tervin/PageHeader";
import { t } from "../../lib/strings";
import { useUsage, type BoardFigure } from "./useUsage";

/**
 * Usage (spec 011, after spec 048): this window's agents and the ledger's gate results, in
 * the bordered sections Diagnostics draws, and the list of what is not drawn yet. Every word
 * but the empty states comes from `useUsage`; those stay literal here because
 * `components/empty.dom.test.tsx` reads them out of this file. No bar: a count in words.
 */

function Section({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section data-testid={testId} aria-label={title} className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
      <h2 className="m-0 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const SENTENCE = "m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]";

/** One of the board's figures: its sentence, its counts and its exclusions, or why it is missing. */
function Figure({ title, testId, about, figure }: { title: string; testId: string; about?: string; figure: BoardFigure }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-1">
      <h3 className="m-0 text-sm font-medium">{title}</h3>
      {about && <p className={SENTENCE}>{about}</p>}
      {"failed" in figure ? (
        <p className={SENTENCE}>{figure.failed}</p>
      ) : (
        <>
          <p className="m-0 text-sm">{figure.sentence}</p>
          {figure.rows.length > 0 && (
            <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
              {figure.rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-sm">{row.label}</dt>
                  <dd className="m-0 text-right text-sm tabular-nums">{row.count}</dd>
                </div>
              ))}
            </dl>
          )}
          {figure.notes.map((note) => <p key={note} className={SENTENCE}>{note}</p>)}
        </>
      )}
    </div>
  );
}
const TH = "py-1.5 pr-4 text-left text-xs font-medium whitespace-nowrap text-muted-foreground";
const TD = "py-1.5 pr-4 align-top";
const NOTE = "text-xs text-muted-foreground";

export function UsageSurface() {
  const usage = useUsage();
  const { ledger } = usage;
  return (
    <div className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground" data-testid="usage-surface">
      <PageHeader title="Usage" note={usage.agents.some((row) => row.estimated) ? t("usage.note") : undefined} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4">
        <Section title={t("usage.agents")} testId="usage-agents">
          <p className={SENTENCE}>{t("usage.agents.about")}</p>
          {usage.agents.length === 0 ? (
            <div data-testid="usage-agents-empty">
              <Empty
                absent="No agent in this window has reported tokens or a cost"
                route={{ kind: "chord", action: "thread.new", otherwise: "New Thread in the command palette", does: "starts a Thread." }}
              >
                <p className={SENTENCE}>A runtime reports usage when a turn ends, and some never do.</p>
              </Empty>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table aria-label={t("usage.agents")} className="w-full border-collapse text-sm">
                  <thead>
                    <tr>
                      {(["agent", "reports", "tokens", "cost"] as const).map((column) => (
                        <th key={column} scope="col" className={TH}>{t(`usage.column.${column}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {usage.agents.map((row) => (
                      <tr key={row.id} data-testid="usage-agent" className="border-t">
                        <td className={TD}>
                          <div>{row.title}</div>
                          <div className={NOTE}>{row.runtime}</div>
                          {row.partial && <p className={`m-0 ${NOTE}`}>{row.partial}</p>}
                        </td>
                        <td className={`${TD} tabular-nums`}>
                          <div>{row.reports}</div>
                          <div className={NOTE}>{row.newest}</div>
                        </td>
                        <td className={`${TD} tabular-nums`} title={row.breakdown ?? undefined}>
                          <div>{row.tokens}</div>
                          {row.tokensAt && <div className={NOTE}>{row.tokensAt}</div>}
                        </td>
                        <td className={`${TD} tabular-nums`}>
                          <div>{row.cost}</div>
                          {row.costAt && <div className={NOTE}>{row.costAt}</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={SENTENCE}>{usage.cost}</p>
            </>
          )}
        </Section>

        <Section title={t("usage.gates")} testId="usage-gates">
          {ledger.state === "reading" && <p className={SENTENCE} role="status">{t("usage.gates.reading")}</p>}
          {ledger.state === "unread" && (
            <div data-testid="usage-gates-unreadable">
              <Empty absent="The ledger could not be read" route={{ kind: "control", label: "Read the ledger again", onPress: usage.readAgain }}>
                <p className={SENTENCE}>{ledger.problem}</p>
              </Empty>
            </div>
          )}
          {ledger.state === "empty" && (
            <div data-testid="usage-gates-empty">
              <Empty
                absent="No runs are recorded in this machine's ledger"
                route={{ kind: "chord", action: "pane.new", otherwise: "New pane in the command palette", does: "opens a shell; its finished commands are runs." }}
              />
            </div>
          )}
          {ledger.state === "read" && (
            <>
              <p className={SENTENCE}>{ledger.which}</p>
              <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                {ledger.rows.map((row) => (
                  <div key={row.gate} className="contents" data-testid="usage-gate">
                    <dt className="text-sm">{row.label}</dt>
                    <dd className="m-0 text-right text-sm tabular-nums">{row.count}</dd>
                  </div>
                ))}
              </dl>
              <p className={SENTENCE}>{t("usage.gates.unknown")}</p>
            </>
          )}
        </Section>

        <Section title={t("usage.board")} testId="usage-board">
          <p className={SENTENCE}>{t("usage.board.about")}</p>
          {usage.board.state === "reading" && <p className={SENTENCE} role="status">{t("usage.board.reading")}</p>}
          {usage.board.state === "unread" && <p className={SENTENCE}>{t("usage.board.unread", { problem: usage.board.problem })}</p>}
          {usage.board.state === "read" && (
            <>
              <Figure title={t("usage.verdicts")} testId="usage-verdicts" figure={usage.board.verdicts} />
              <Figure title={t("usage.waits")} testId="usage-waits" about={t("usage.waits.about")} figure={usage.board.waits} />
            </>
          )}
        </Section>

        <Section title={t("usage.notDrawn")} testId="usage-not-drawn">
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {usage.notDrawn.map((row) => (
              <li key={row.what}>
                <div>{row.what}</div>
                <p className={SENTENCE}>{row.why}</p>
              </li>
            ))}
          </ul>
          <p className={SENTENCE}>{t("usage.notDrawn.where")}</p>
        </Section>
      </div>
    </div>
  );
}
