import type { ReactNode } from "react";
import { Button } from "../../design/glow/Button";
import { Chip } from "../../design/glow/Chip";
import { Empty } from "../../design/glow/Empty";
import { Panel } from "../../design/glow/Panel";
import { Pill } from "../../design/glow/Pill";
import { Cell, Row, Table } from "../../design/glow/Table";
import { useOverview, type FactRow, type OverviewSection, type ThreadRow } from "./useOverview";

/**
 * One section: its title, whose figures they are, and one of four bodies.
 *
 * A read in flight, a read that failed and a read that answered with nothing are three
 * different facts, and each is a sentence here so that none of them is an empty box.
 */
function Section({ section, children }: { section: OverviewSection; children?: ReactNode }) {
  return (
    <section data-testid={`overview-${section.id}`} aria-label={section.title} style={{ minWidth: 0 }}>
      <Panel className="col">
        <div className="col" style={{ gap: "var(--sp-3)", padding: "var(--sp-5)", minWidth: 0 }}>
          <div className="row" style={{ gap: "var(--sp-3)", alignItems: "center" }}>
            <span className="label">{section.title}</span>
            {section.count !== null && <Chip kind="count" label={section.count} />}
          </div>
          {section.scope !== null && <p className="meta" style={{ margin: 0 }}>{section.scope}</p>}
          {section.reading !== null && <p className="meta" role="status">{section.reading}</p>}
          {section.unread !== null && (
            <Empty {...section.unread}>
              <p className="meta">{section.reason}</p>
            </Empty>
          )}
          {section.empty !== null && <Empty {...section.empty} />}
          {section.reading === null && section.unread === null && section.empty === null && children}
        </div>
      </Panel>
    </section>
  );
}

function Threads({ label, rows, open }: { label: string; rows: ThreadRow[]; open: (row: ThreadRow) => void }) {
  return (
    <Table columns={["Thread", "Role", "Runtime", "State", "Deadline"]} label={label}>
      {rows.map((row) => (
        <Row key={row.id} state={row.waiting ? "waiting" : "idle"} onClick={() => open(row)}>
          <Cell>
            <span style={{ overflowWrap: "anywhere" }}>{row.title}</span>
            {row.sub !== null && <p className="meta" style={{ margin: 0 }}>{row.sub}</p>}
          </Cell>
          <Cell>{row.role}</Cell>
          <Cell><span className="mono meta">{row.runtime}</span></Cell>
          <Cell><span title={row.pill.why ?? undefined}><Pill state={row.pill.state} label={row.pill.label} /></span></Cell>
          <Cell>{row.deadline !== null && <span title={row.deadline.why}>{row.deadline.word}</span>}</Cell>
        </Row>
      ))}
    </Table>
  );
}

function Facts({ label, rows }: { label: string; rows: FactRow[] }) {
  return (
    <Table columns={["What", "Observed", "Note"]} label={label}>
      {rows.map((row) => (
        <Row key={row.name}>
          <Cell>{row.name}</Cell>
          <Cell><span className="mono">{row.value}</span></Cell>
          <Cell><span className="meta">{row.detail}</span></Cell>
        </Row>
      ))}
    </Table>
  );
}

export function OverviewSurface() {
  const overview = useOverview();
  const { sections } = overview;
  return (
    <div className="col grow" data-testid="overview-surface" style={{ gap: "var(--sp-5)", padding: "var(--sp-4)", minWidth: 0, minHeight: 0, overflow: "auto" }}>
      <Panel>
        <div className="col" style={{ gap: "var(--sp-2)", padding: "var(--sp-5)" }}>
          <span className="label">overview</span>
          <h1 className="surface-title">{overview.title}</h1>
          <p className="surface-line">{overview.line}</p>
          <div className="row" style={{ gap: "var(--sp-3)", alignItems: "center", flexWrap: "wrap" }}>
            <span data-testid="overview-read-again"><Button variant="ghost" onClick={overview.readAgain}>Read again</Button></span>
            <span className="meta" data-testid="overview-read-at">{overview.readAt}</span>
          </div>
        </div>
      </Panel>

      <Section section={sections.waiting}>
        <Threads label="Threads waiting on you" rows={overview.waiting} open={overview.open} />
      </Section>
      <Section section={sections.running}>
        <Threads label="Threads running now" rows={overview.running} open={overview.open} />
      </Section>

      <Section section={sections.gates}>
        <Table columns={["Gate", "Task", "Summary", "Open for", "Waiting on it"]} label="Open gates">
          {overview.gates.map((row) => (
            <Row key={row.id}>
              <Cell>{row.kind}</Cell>
              <Cell>{row.task}</Cell>
              <Cell>{row.summary}</Cell>
              <Cell numeric>{row.age}</Cell>
              <Cell>{row.deadline}</Cell>
            </Row>
          ))}
        </Table>
      </Section>

      <Section section={sections.tasks}>
        {overview.tasks !== null && (
          <>
            <div className="row" style={{ gap: "var(--sp-3)", flexWrap: "wrap", alignItems: "center" }}>
              {overview.tasks.columns.map((column) => (
                <span key={column.title} className="row" style={{ gap: "var(--sp-2)", alignItems: "center" }}>
                  <span className="meta">{column.title}</span>
                  <Chip kind="count" label={String(column.count)} />
                </span>
              ))}
            </div>
            <p className="meta" style={{ margin: 0 }}>{overview.tasks.outside}</p>
            <p className="meta" style={{ margin: 0 }}>{overview.tasks.criteria}</p>
          </>
        )}
      </Section>

      <Section section={sections.runs}>
        <Table columns={["Run", "Actor", "Outcome", "Gate"]} label="Recent runs">
          {overview.runs.map((row) => (
            <Row key={row.id}>
              <Cell><span style={{ overflowWrap: "anywhere" }}>{row.intent}</span></Cell>
              <Cell>{row.actor}</Cell>
              <Cell>{row.outcome}</Cell>
              <Cell><span title={row.gateWhy}>{row.gate}</span></Cell>
            </Row>
          ))}
        </Table>
      </Section>

      <Section section={sections.repository}>
        <Facts label="Repository" rows={overview.repository} />
      </Section>
      <Section section={sections.knowledge}>
        <Facts label="Knowledge" rows={overview.knowledge} />
      </Section>

      {/* Last, and stated rather than omitted, in the Board's form: what the design draws
          on this surface that no read the window has can fill. */}
      <section aria-label="What Overview does not draw yet" data-testid="overview-absences" style={{ flex: "none" }}>
        <Panel className="col">
          <div className="col" style={{ gap: "var(--sp-3)", padding: "var(--sp-5)", minWidth: 0 }}>
            <span className="label">not drawn in this tree yet</span>
            {overview.absences.map((absence) => (
              <p key={absence.what} className="meta" style={{ margin: 0 }}>
                <span className="dim">{absence.what}</span> {absence.because}
              </p>
            ))}
          </div>
        </Panel>
      </section>
    </div>
  );
}
