/**
 * The git views inside Review: each is a hook's words drawn by `design/tervin/ReviewHistory.tsx`
 * under one header, whose way back is to the changes.
 */

import type { ReactNode } from "react";
import { Button } from "../../components/ui/button";
import { PageHeader } from "../../design/tervin/PageHeader";
import { BlameRows, GitPage, GraphRows } from "../../design/tervin/ReviewHistory";
import { useWorkspace } from "../../lib/store";
import { useBlame, useGraph } from "./useGitHistory";

function View({ title, onRefresh, children }: { title: string; onRefresh: () => void; children: ReactNode }) {
  const showReview = useWorkspace((s) => s.showReview);
  return (
    <GitPage
      header={
        <PageHeader title={title}>
          <Button variant="ghost" onClick={() => showReview("changes")}>Back to changes</Button>
          <Button variant="ghost" onClick={onRefresh}>Refresh</Button>
        </PageHeader>
      }
    >
      {children}
    </GitPage>
  );
}

export function GraphView() {
  const graph = useGraph();
  return <View title="Commit graph" onRefresh={graph.again}><GraphRows graph={graph} /></View>;
}

export function BlameView() {
  const blame = useBlame();
  return <View title="Blame" onRefresh={blame.again}><BlameRows blame={blame} /></View>;
}
