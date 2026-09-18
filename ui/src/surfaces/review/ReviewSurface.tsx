import { Button } from "../../design/glow/Button";
import { Chip } from "../../design/glow/Chip";
import { DiffView } from "../../design/glow/DiffView";
import { Empty } from "../../design/glow/Empty";
import { Panel } from "../../design/glow/Panel";
import { Pill } from "../../design/glow/Pill";
import { Select } from "../../design/glow/Select";
import { Cell, Row, Table } from "../../design/glow/Table";
import { Tabs } from "../../design/glow/Tabs";
import { MARKER_COLUMN, PathLabel } from "../../lib/pathlabel";
import { useChanges } from "./useChanges";
import { VerdictBar } from "./VerdictBar";

export function ReviewSurface() {
  const review = useChanges();
  return (
    <div className="review-surface col">
      <div className="review-tabs">
        <Tabs items={review.tabs} value={review.tab} onChange={review.onTab} />
      </div>
      {review.tab === "changes" && <VerdictBar verdict={review.verdict} />}
      {review.unavailable ? (
        <Empty {...review.unavailable} />
      ) : (
        <>
          {review.leftovers && (
            <div className="review-band col selectable" data-testid="review-leftovers">
              <div className="meta">{review.leftovers.text}</div>
              {review.leftovers.rows.map((row) => (
                <div key={row.path} className="meta mono truncate" title={row.path}>
                  {row.text}
                </div>
              ))}
              {review.leftovers.rest && <div className="meta">{review.leftovers.rest}</div>}
            </div>
          )}
          {review.paneElsewhere && (
            <div className="review-band meta selectable" data-testid="review-pane-elsewhere">
              {review.paneElsewhere}
            </div>
          )}
          <div className="review-regions row-stretch grow">
            <div className="review-tree" data-testid="review-files">
              <div className="review-head col">
                <h2 className="review-title">{review.title}</h2>
                <p className="review-line">{review.line}</p>
                <div className="review-scopes row">
                  {review.scopes.map((scope) => (
                    <Chip key={scope.id} kind="filter" label={scope.label} title={scope.why}
                      selected={scope.selected} onPress={scope.onPress} />
                  ))}
                </div>
                <div className="review-controls row">
                  <Button variant="ghost" size="inline" onClick={review.onView}>
                    {review.viewLabel}
                  </Button>
                  <Button variant="ghost" size="inline" label={review.refreshLabel}
                    onClick={review.onRefresh} {...review.refreshDisabled}>
                    {review.refreshText}
                  </Button>
                </div>
                {review.checkout && <Select {...review.checkout} />}
              </div>
              <div className="review-file-scroll grow">
                <Table columns={review.columns} label={review.tableLabel} layout="fixed">
                  {review.files.map((file) => (
                    <Row key={file.path} selected={file.selected} title={file.path} onClick={file.onSelect}>
                      <Cell>
                        <div className="review-file-content row-stretch">
                          <span className="review-seam" aria-hidden="true" style={file.seam} />
                          <span className="col grow">
                            <span className="review-file-line row">
                              <span className="meta tabular" style={{ width: MARKER_COLUMN, flex: "none" }} title={file.kind}>
                                {file.marker}
                              </span>
                              <span className="review-file-name mono truncate grow">{file.name}</span>
                              <span className="meta mono tabular">{file.counts}</span>
                            </span>
                            <span className="review-file-line row">
                              <span className="review-file-directory mono truncate grow" data-testid="review-file-dir">
                                {file.directory}
                              </span>
                              {file.reviewed && <Pill {...file.reviewed} />}
                            </span>
                          </span>
                        </div>
                      </Cell>
                    </Row>
                  ))}
                </Table>
              </div>
              {review.attribution && (
                <div className="review-attribution col" data-testid="review-attribution">
                  <div className="meta">{review.attribution.author}</div>
                  {review.attribution.overlap && <div className="meta tone-amber">{review.attribution.overlap}</div>}
                  {review.attribution.limit && <div className="meta">{review.attribution.limit}</div>}
                </div>
              )}
            </div>
            <Panel className="review-diff-panel col grow">
              {review.active && (
                <div className="review-diff-head row">
                  <span className="review-file-heading row">
                    <PathLabel path={review.active.path} size="control" />
                    {review.active.changedBy && <span className="meta truncate">{review.active.changedBy}</span>}
                  </span>
                  <Button variant="ghost" size="inline" pressed={review.active.reviewed}
                    title={review.active.reviewedTitle} onClick={review.active.onReviewed}>
                    {review.active.reviewedLabel}
                  </Button>
                </div>
              )}
              <div className="review-diff-scroll grow">
                {review.empty ? (
                  <div data-testid="review-empty"><Empty {...review.empty} /></div>
                ) : (
                  review.hunks.map((hunk) => (
                    <div key={hunk.id}>
                      <div className="review-hunk-head row meta" style={hunk.boundary}>
                        <code className="mono tabular grow truncate">{hunk.header}</code>
                        <Button variant="ghost" size="inline" title={hunk.action.title}
                          onClick={hunk.action.onClick} {...hunk.disabled}>
                          {hunk.action.label}
                        </Button>
                        {hunk.confirming ? (
                          <>
                            <span className="tone-amber">{review.revert.confirm}</span>
                            <Button variant="ghost" size="inline" onClick={hunk.onConfirm} {...hunk.disabled}>
                              {review.revert.do}
                            </Button>
                            <Button variant="ghost" size="inline" onClick={hunk.onCancel}>
                              {review.revert.cancel}
                            </Button>
                          </>
                        ) : (
                          <Button variant="ghost" size="inline" title={review.revert.title}
                            onClick={hunk.onRevert} {...hunk.disabled}>
                            {review.revert.label}
                          </Button>
                        )}
                      </div>
                      <div data-testid={hunk.testId}><DiffView {...hunk.diff} /></div>
                    </div>
                  ))
                )}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
