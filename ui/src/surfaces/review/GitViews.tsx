/**
 * The git views inside Review: each is a hook's words drawn by `design/tervin/ReviewHistory.tsx`
 * or `ReviewRewrite.tsx` under one header, whose way back is to the changes.
 */

import type { ReactNode } from "react";
import { HostNote } from "../../components/HostNote";
import { Button } from "../../components/ui/button";
import { LaunchpadRows } from "../../design/tervin/Launchpad";
import { PageHeader } from "../../design/tervin/PageHeader";
import { CommitRows, CompareRows } from "../../design/tervin/ReviewCommit";
import { PullRows } from "../../design/tervin/ReviewPull";
import { BlameRows, GitPage, GraphRows } from "../../design/tervin/ReviewHistory";
import { CheckpointRows, RebaseRows, StashRows } from "../../design/tervin/ReviewRewrite";
import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { useBranchPull } from "./useBranchPull";
import { useCommit, useCompare } from "./useCommit";
import { useBlame, useGraph } from "./useGitHistory";
import { useLaunchpad } from "./useLaunchpad";
import { useCheckpoints, useRebase, useStashes } from "./useRewrite";

function View({ title, onRefresh, children }: { title: string; onRefresh: () => void; children: ReactNode }) {
  const showReview = useWorkspace((s) => s.showReview);
  const view = useWorkspace((s) => s.reviewView);
  const { root } = useWorkspace((s) => s.reviewAt);
  return (
    <GitPage
      header={
        <PageHeader title={title}>
          <Button variant="ghost" onClick={() => showReview("changes")}>{t("gitViews.backToChanges")}</Button>
          {(view === "compare" || view === "commit") && (
            <Button variant="ghost" onClick={() => showReview("pull", { root, path: null })}>{t("gitViews.pullRequest")}</Button>
          )}
          <Button variant="ghost" onClick={onRefresh}>{t("gitViews.refresh")}</Button>
        </PageHeader>
      }
    >
      <HostNote of="review" />
      {children}
    </GitPage>
  );
}

export function GraphView() {
  const graph = useGraph();
  return <View title={t("gitViews.commitGraph")} onRefresh={graph.again}><GraphRows graph={graph} /></View>;
}

export function BlameView() {
  const blame = useBlame();
  return <View title={t("gitViews.blame")} onRefresh={blame.again}><BlameRows blame={blame} /></View>;
}

export function StashesView() {
  const stashes = useStashes();
  return <View title={t("gitViews.stashes")} onRefresh={stashes.again}><StashRows stashes={stashes} /></View>;
}

export function LaunchpadView() {
  const launchpad = useLaunchpad();
  return <View title={t("launchpad.title")} onRefresh={launchpad.again}><LaunchpadRows launchpad={launchpad} /></View>;
}

export function RebaseView() {
  const rebase = useRebase();
  return <View title={t("gitViews.rebase")} onRefresh={rebase.again}><RebaseRows rebase={rebase} /></View>;
}

/** One per project: a message typed in one, and what a press there came to, are not another's. */
export function CommitView() {
  return <CommitPage key={useWorkspace((s) => s.environment?.project_root ?? "")} />;
}

function CommitPage() {
  const view = useCommit();
  return <View title={t("gitViews.commitAndPush")} onRefresh={view.again}><CommitRows view={view} /></View>;
}

export function CompareView() {
  const compare = useCompare();
  return <View title={t("gitViews.compare")} onRefresh={compare.again}><CompareRows compare={compare} /></View>;
}

/** One per project, as {@link CommitView} is: a title and a text are for one repository. */
export function PullView() {
  return <PullPage key={useWorkspace((s) => s.environment?.project_root ?? "")} />;
}

function PullPage() {
  const pull = useBranchPull();
  return <View title={t("gitViews.pullRequest")} onRefresh={pull.again}><PullRows pull={pull} /></View>;
}

export function CheckpointsView() {
  const checkpoints = useCheckpoints();
  return <View title={t("gitViews.checkpoints")} onRefresh={checkpoints.again}><CheckpointRows checkpoints={checkpoints} /></View>;
}
