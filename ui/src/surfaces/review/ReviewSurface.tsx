/**
 * Review: the change sets on the left, the open one on the right (`design/screens/Review.html`).
 *
 * The list, the detail and the diff are drawn by `design/tervin/Review.tsx` and
 * `DiffView.tsx`, which Tailwind reads; this file holds what is not drawing, and the empty
 * state, which `components/empty.dom.test.tsx` reads out of this file. Every word comes from
 * `useChanges()`. The verdict bar and the two bands above the columns are still the Glow
 * pieces they were.
 */

import { Button } from "../../components/ui/button";
import { Empty } from "../../design/glow/Empty";
import { PageHeader } from "../../design/tervin/PageHeader";
import { ChangeSetDetail, ChangeSetList, ReviewFrame } from "../../design/tervin/Review";
import { useChanges } from "./useChanges";
import { VerdictBar } from "./VerdictBar";

export function ReviewSurface() {
  const review = useChanges();
  return (
    <ReviewFrame
      header={
        <PageHeader title="Review" note={review.count}>
          {/* Not dimmed while a read is out: a second read supersedes the first. */}
          <Button variant="ghost" onClick={review.onRefresh}>
            {review.refreshLabel}
          </Button>
        </PageHeader>
      }
      top={
        <>
          <VerdictBar verdict={review.verdict} />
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
        </>
      }
      list={<ChangeSetList sets={review.sets} />}
    >
      {review.empty ? (
        <div data-testid="review-empty"><Empty {...review.empty} /></div>
      ) : (
        review.detail && (
          <ChangeSetDetail detail={review.detail} busy={review.busy}
            applying={review.applying} report={review.report} />
        )
      )}
    </ReviewFrame>
  );
}
