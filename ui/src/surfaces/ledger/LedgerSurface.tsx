import { Button } from "../../design/glow/Button";
import { Chip } from "../../design/glow/Chip";
import { Empty } from "../../design/glow/Empty";
import { Panel } from "../../design/glow/Panel";
import { Pill } from "../../design/glow/Pill";
import { Cell, Row, Table } from "../../design/glow/Table";
import { useLedger } from "./useLedger";

export function LedgerSurface() {
  const ledger = useLedger();

  return (
    <div className="col grow" style={{ gap: "var(--sp-6)", padding: "var(--sp-4)", minWidth: 0, minHeight: 0 }}>
      {ledger.unread ? (
        <div className="meta tone-amber" data-testid="ledger-unread">{ledger.unread}</div>
      ) : (
        <>
          <Panel>
            <div className="row" style={{ gap: "var(--sp-7)", padding: "var(--sp-7)", flexWrap: "wrap", alignItems: "flex-end" }}>
              <div className="col grow" style={{ gap: "var(--sp-2)" }}>
                <span className="label">ledger</span>
                <h1 className="surface-title">{ledger.title}</h1>
                <p className="surface-line">{ledger.line}</p>
              </div>
              <div className="col" style={{ gap: "var(--sp-2)", maxWidth: "62ch" }}>
                <div className="row" style={{ gap: "var(--dc-3)", flexWrap: "wrap", alignItems: "center" }}>
                  <div className="col">
                    <span className={ledger.seal.className} title={ledger.seal.why} data-testid="ledger-seal-state">
                      <Pill state={ledger.seal.pill} label={ledger.seal.state} />
                    </span>
                    <span className="mono meta dim">{ledger.seal.detail}</span>
                  </div>
                  <Button {...ledger.checkButton} />
                  <Button {...ledger.exportButton} />
                </div>
                <span className="meta" data-testid="ledger-caveat">{ledger.caveat}</span>
              </div>
            </div>
          </Panel>

          <div className="row" role="group" aria-label={ledger.controlsLabel} style={{ gap: "var(--dc-3)", flexWrap: "wrap" }}>
            <input
              className="glow-field"
              value={ledger.query}
              onChange={ledger.onQueryChange}
              placeholder={ledger.searchPlaceholder}
              aria-label={ledger.searchLabel}
              spellCheck={false}
              autoComplete="off"
              data-testid="ledger-search"
              style={{ flex: "1 1 220px", maxWidth: "40ch", height: "var(--h-32)" }}
            />
            {ledger.filters.map((filter) => (
              <span key={filter.id} title={filter.why}>
                <Chip kind="filter" label={filter.label} selected={filter.selected} onPress={filter.onPress} />
              </span>
            ))}
            {ledger.count !== null && <span className="meta" data-testid="ledger-count">{ledger.count}</span>}
          </div>

          {ledger.result && <div className={ledger.result.className} data-testid={ledger.result.testId}>{ledger.result.text}</div>}
          {ledger.reading && <div className="meta" data-testid="ledger-reading">{ledger.reading}</div>}
          {ledger.empty && (
            <div data-testid="ledger-empty">
              <Empty absent="No rows in the ledger." route={ledger.emptyRoute} />
            </div>
          )}
          {ledger.hasRuns && (
            <Panel className="col grow">
              <div className="grow" style={{ overflow: "auto", minWidth: 0, minHeight: 0 }}>
                <Table columns={ledger.columns} label={ledger.tableLabel}>
                  {ledger.rows.map((row) => (
                    <Row key={row.id} onClick={row.onSelect}>
                      <Cell>
                        <span title={row.who.why} className="row" style={{ gap: "var(--dc-2)", alignItems: "baseline" }}>
                          <span className={row.who.className}>{row.who.name}</span>
                          {row.who.role && <span className="label dim">{row.who.role}</span>}
                          {row.threadButton && (
                            <span onClick={ledger.stopRowAction} onKeyDown={ledger.stopRowAction}>
                              <Button {...row.threadButton} />
                            </span>
                          )}
                        </span>
                      </Cell>
                      <Cell>
                        <span title={row.does}>
                          <span className="mono truncate" title={row.intentWhy} style={{ display: "block", maxWidth: "48ch" }}>{row.intent}</span>
                        </span>
                      </Cell>
                      <Cell numeric>
                        <span className="mono meta dim tabular" title={row.at.full}>{row.at.short}</span>
                      </Cell>
                      <Cell numeric><span className="mono meta tabular">{row.duration}</span></Cell>
                      <Cell numeric>
                        <span className="tabular" title={row.end.why}>
                          <Pill state={row.end.state} label={row.end.word} />
                        </span>
                      </Cell>
                      <Cell><span className={row.gate.tone} title={row.gate.why}>{row.gate.word}</span></Cell>
                    </Row>
                  ))}
                </Table>
                {ledger.noMatch && (
                  <div data-testid="ledger-nomatch">
                    <Empty absent={ledger.noMatchLead} route={ledger.noMatchRoute}>
                      <p className="meta">{ledger.noMatchWay}</p>
                    </Empty>
                  </div>
                )}
              </div>
              <p className="meta" data-testid="ledger-stoppable-explanation" style={{ padding: "var(--sp-4)" }}>{ledger.stoppableWhy}</p>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
