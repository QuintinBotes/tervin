/**
 * Review: the change sets on the left, the open one on the right (`design/screens/Review.html`).
 *
 * The list, the detail and the diff are drawn by `design/tervin/Review.tsx` and
 * `DiffView.tsx`, which Tailwind reads; this file holds what is not drawing, and the empty
 * state, which `components/empty.dom.test.tsx` reads out of this file. Every word comes from
 * `useChanges()`.
 */

import { useEffect } from "react";
import * as api from "../../lib/api";
import { Button } from "../../components/ui/button";
import { HostNote } from "../../components/HostNote";
import { PartnerSheet } from "../../components/PartnerSheet";
import { Empty } from "../../design/tervin/Empty";
import { PageHeader } from "../../design/tervin/PageHeader";
import { CandidateDetail, ChangeSetDetail, ChangeSetList, ReviewFrame } from "../../design/tervin/Review";
import { BreakerSection, ConflictsSection, OverlapSection, ReachSection } from "../../design/tervin/ReviewGit";
import { ChecksSection } from "../../design/tervin/Checks";
import { MergeQueueSection } from "../../design/tervin/MergeQueue";
import { ReviewVoiceSection } from "../../design/tervin/ReviewVoice";
import { useWorkspace } from "../../lib/store";
import { BlameView, CheckpointsView, CommitView, CompareView, GraphView, LaunchpadView, PullView, RebaseView, StashesView } from "./GitViews";
import { useBreaker, useBreakerSession } from "./useBreaker";
import { useChanges } from "./useChanges";
import { useConflicts } from "./useConflicts";
import { useMergeQueue } from "./useMergeQueue";
import { useMergeSets } from "./useMergeSets";
import { useOverlap } from "./useOverlap";
import { t } from "../../lib/strings";
import { UnknotReach } from "../../design/tervin/UnknotReach";
import { useReviewMap } from "./useReviewMap";
import { useReach } from "./useReach";
import { useReviewVoice } from "./useReviewVoice";
import { VerdictBar } from "./VerdictBar";

/** The changes, or the git view the store names: the palette and a change set open one. */
export function ReviewSurface() {
  const view = useWorkspace((s) => s.reviewView);
  const root = useWorkspace((s) => s.reviewAt.root);
  if (view === "graph") return <GraphView />;
  if (view === "blame") return <BlameView />;
  if (view === "stashes") return <StashesView />;
  if (view === "launchpad") return <LaunchpadView />;
  if (view === "rebase") return <RebaseView />;
  // Keyed, so a restore's answer about one copy is never drawn under another.
  if (view === "checkpoints") return <CheckpointsView key={root ?? ""} />;
  if (view === "commit") return <CommitView key={root ?? ""} />;
  if (view === "compare") return <CompareView />;
  if (view === "pull") return <PullView key={root ?? ""} />;
  return <Changes />;
}

function Breaker({ session }: { session: ReturnType<typeof useBreakerSession> }) {
  return <BreakerSection breaker={useBreaker(session)} />;
}

function Changes() {
  const review = useChanges();
  const showReview = useWorkspace((s) => s.showReview);
  const overlap = useOverlap();
  const reach = useReach(review.root);
  const breaker = useBreakerSession(review.root, review.loadedAt);
  const voice = useReviewVoice(review.root);
  const map = useReviewMap(review.paths, overlap.paths);
  // A settled conflict changes the files the change sets below are drawn from.
  const conflicts = useConflicts(review.onRefresh);
  const queue = useMergeQueue(review.verdict.rows, overlap.shared);
  const together = useMergeSets(review.verdict.rows, queue.sets, queue.again);
  // A merge that stops sends the person to Conflicts, which read before the rebase left one.
  const { again: readConflicts } = conflicts;
  const { again: readOverlap } = overlap;
  useEffect(() => {
    const stop = api.on(api.MERGE_EVENT, () => { readConflicts(); readOverlap(); });
    return () => { void stop.then((done) => done()); };
  }, [readConflicts, readOverlap]);

  function importers(path: string) {
    if (map.problem) return null;
    const row = map.results.get(path);
    return (
      <div key={path} className="w-full px-3.5 py-1 text-xs">
        {!row ? t("unknot.reading") : "problem" in row ? row.problem
          : <UnknotReach path={path} reach={row} review />}
      </div>
    );
  }

  return (
    <ReviewFrame
      header={
        <PageHeader title={t("review.review")} note={review.count}>
          {/* Here and not with a change set's own views: a clean copy still has commits to push. */}
          <Button variant="ghost" onClick={() => showReview("commit", { root: review.root || null, path: null })}>{t("review.commitAndPush")}</Button>
          <Button variant="ghost" onClick={() => showReview("compare", { root: review.root || null, path: null })}>{t("review.compare")}</Button>
          <Button variant="ghost" onClick={() => showReview("pull", { root: review.root || null, path: null })}>{t("review.pullRequest")}</Button>
          {/* Not dimmed while a read is out: a second read supersedes the first. */}
          <Button variant="ghost" onClick={() => { review.onRefresh(); overlap.again(); conflicts.again(); queue.again(); reach.clear(); map.again(); }}>
            {review.refreshLabel}
          </Button>
        </PageHeader>
      }
      top={
        <>
          <HostNote of="review" />
          <VerdictBar verdict={review.verdict} status={map.status}
            // Only of the chosen Task's own checkout, which choosing it puts on screen, and not of
            // Orbit's candidate, which is a commit that session never saw.
            breaker={!review.verdict.candidate && (review.verdict.chosen?.task.worktree ?? "") === review.root ? breaker.note : null} />
          <Breaker key={breaker.here} session={breaker} />
          <OverlapSection overlap={overlap} importers={importers} />
          <ReachSection reach={reach} />
          <ReviewVoiceSection voice={voice} />
          <ConflictsSection conflicts={conflicts} />
          <ChecksSection check={review.check} onPartner={review.onPartner} />
          <MergeQueueSection queue={queue} together={together} />
          {review.leftovers && (
            <div
              className="flex flex-none flex-col gap-1 border-b px-3 py-1 text-xs text-muted-foreground select-text"
              data-testid="review-leftovers"
            >
              <div>{review.leftovers.text}</div>
              {review.leftovers.rows.map((row) => (
                <div
                  key={row.path}
                  className="min-w-0 overflow-hidden font-mono text-ellipsis whitespace-nowrap"
                  title={row.path}
                >
                  {row.text}
                </div>
              ))}
              {review.leftovers.rest && <div>{review.leftovers.rest}</div>}
            </div>
          )}
          {review.paneElsewhere && (
            <div
              className="flex-none border-b px-3 py-1 text-xs text-muted-foreground select-text"
              data-testid="review-pane-elsewhere"
            >
              {review.paneElsewhere}
            </div>
          )}
        </>
      }
      list={<ChangeSetList sets={review.sets} />}
    >
      {review.partner && (
        <PartnerSheet key={review.partner.taskId} taskId={review.partner.taskId} mode="review"
          returnFocusTo={null} onClose={review.partner.close} />
      )}
      {map.problem && (review.paths.length > 0 || overlap.paths.length > 0 || review.verdict.chosen) && (
        <p className="m-0 text-xs text-muted-foreground">{map.problem}</p>
      )}
      {review.committed && (
        <CandidateDetail key={review.committed.key} candidate={review.committed} title={t("verdict.change.title")} />
      )}
      {review.verdict.candidate ? (
        <CandidateDetail key={review.verdict.candidate.key} candidate={review.verdict.candidate} />
      ) : review.empty ? (
        <div data-testid="review-empty"><Empty {...review.empty} /></div>
      ) : (
        review.detail && (
          <ChangeSetDetail importers={importers} detail={review.detail} busy={review.busy}
            applying={review.applying} report={review.report} />
        )
      )}
    </ReviewFrame>
  );
}
