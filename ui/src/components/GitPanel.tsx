/**
 * Git status.
 *
 * Reports the repository as git itself would, including the state that changes
 * what a commit means — a rebase or merge in progress is surfaced prominently
 * rather than hidden behind a changed-file count.
 */

import { useEffect, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HostNote } from "./HostNote";
import * as api from "../lib/api";
import { markerFor } from "../lib/changekind";
import { describeError, useWorkspace } from "../lib/store";
import { MARKER_COLUMN, PathLabel } from "../lib/pathlabel";
import { Literal } from "@/design/tervin/Literal";
import { t } from "@/lib/strings";

export function GitPanel() {
  const s = useWorkspace();
  const git = s.gitStatus;

  useEffect(() => {
    void s.refreshGit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!git) {
    return (
      <>
        <HostNote of="git" />
        <div data-slot="empty" className="tv max-w-[62ch] p-6 text-sm text-muted-foreground">{t("gitPanel.thisProjectIsNotA")}</div>
      </>
    );
  }

  return (
    <div className="tv flex min-h-0 min-w-0 flex-col bg-background text-foreground">
      <HostNote of="git" />
      <RepositoryState
        git={git}
        actions={(group, files) => (
          <>
            {group === "unstaged" && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  void api
                    .gitStage(git.root, files.map((f) => f.path))
                    // Read again either way: a stage that failed part way staged some.
                    .catch((e) => s.pushNotice(describeError(e)))
                    .finally(() => s.refreshGit())
                }
              >{t("gitPanel.stageAll")}</Button>
            )}
            {group === "staged" && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() =>
                  void api
                    // A rename is staged as two names, and one row.
                    .gitUnstage(
                      git.root,
                      files.flatMap((f) => (f.index_change === "renamed" && f.original_path ? [f.original_path, f.path] : [f.path])),
                    )
                    .then(() => s.refreshGit())
                    .catch((e) => s.pushNotice(describeError(e)))
                }
              >{t("gitPanel.unstageAll")}</Button>
            )}
          </>
        )}
      />
      <div className="px-4 py-3 text-xs text-muted-foreground">{t("gitPanel.tervinNeverCommitsOnYour")}</div>
    </div>
  );
}

/** The groups files are listed in. Their headings are translated, so nothing is decided by one. */
export type StageGroup = "conflicted" | "staged" | "unstaged" | "untracked";

/**
 * A repository as git reports it, this Mac's or a host's (spec 057). `onOpen` makes each file a
 * button, and its name is then somebody else's text: every character that draws nothing is named.
 */
export function RepositoryState({ git, actions, onOpen }: {
  git: api.RepoStatus;
  actions?: (group: StageGroup, files: api.FileStatus[]) => ReactNode;
  onOpen?: (file: api.FileStatus, group: StageGroup) => void;
}) {
  const groups: [StageGroup, api.FileStatus[]][] = [
    ["conflicted", git.files.filter((f) => f.stage === "conflicted")],
    ["staged", git.files.filter((f) => f.stage === "staged" || f.stage === "both")],
    ["unstaged", git.files.filter((f) => f.stage === "unstaged" || f.stage === "both")],
    ["untracked", git.files.filter((f) => f.stage === "untracked")],
  ];

  return (
    <>
      {/* The panel inset, so the branch, the group headers and the paths under them all
          start on the same edge as the `Repository` label in the header above. */}
      <div className="border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {/* A branch is a name the user chose, drawn in the face names are drawn in. */}
          <span className="min-w-0 overflow-hidden font-mono font-semibold text-ellipsis whitespace-nowrap">
            {git.detached ? t("gitPanel.detachedHead") : (git.branch ?? t("gitPanel.noBranch"))}
          </span>
          {git.upstream && <span className="text-xs text-muted-foreground">→ {git.upstream}</span>}
          <div className="min-h-0 min-w-0 flex-1" />
          {git.ahead > 0 && <Badge variant="outline" className="tabular-nums">↑{git.ahead}</Badge>}
          {git.behind > 0 && <Badge variant="outline" className="tabular-nums">↓{git.behind}</Badge>}
        </div>

        {git.operation_in_progress && (
          <div className="mt-2 flex min-w-0 items-center gap-2 rounded-lg border p-2">
            <TriangleAlert className="size-4 flex-none" aria-hidden="true" />
            <span className="text-xs text-muted-foreground">{t("gitPanel.committingNowMeansSomethingDifferent", { operationInProgress: git.operation_in_progress })}</span>
          </div>
        )}

        {git.head_sha && (
          <div className="mt-2 font-mono text-xs text-muted-foreground">
            {git.head_sha.slice(0, 12)}
          </div>
        )}
      </div>

      {groups.map(([group, files]) =>
        files.length === 0 ? null : (
          <div key={group}>
            <div className="flex min-w-0 items-center gap-2 bg-muted/40 px-4 py-1 text-xs text-muted-foreground">
              <span className="min-h-0 min-w-0 flex-1">
                {t(`gitPanel.${group}`)} · {files.length}
              </span>
              {actions?.(group, files)}
            </div>
            {files.map((f) => {
              const kind = f.worktree_change ?? f.index_change ?? "modified";
              return (
                <div
                  key={`${group}-${f.path}`}
                  className="flex min-w-0 items-center gap-2 px-4 py-0.5"
                  title={f.original_path ? `${f.original_path} → ${f.path}` : f.path}
                >
                  {/* The change marker, at the width and in the vocabulary the Review
                      tree and the inspector both use: `markerFor`, never a letter
                      derived here, which drew `U` for both untracked and unmerged. */}
                  <span className="flex-none text-xs text-muted-foreground tabular-nums" style={{ width: MARKER_COLUMN }} title={kind}>
                    {markerFor(kind)}
                  </span>
                  {onOpen ? (
                    <button type="button" className="min-w-0 flex-1 cursor-pointer text-left font-mono text-xs [overflow-wrap:anywhere] hover:underline"
                      onClick={() => onOpen(f, group)}>
                      <Literal text={f.original_path ? `${f.original_path} → ${f.path}` : f.path} />
                    </button>
                  ) : f.original_path ? (
                    // A rename is two paths and one statement, so it is not split: the
                    // arrow is what carries the meaning.
                    <span className="min-h-0 min-w-0 flex-1 overflow-hidden font-mono text-xs text-ellipsis whitespace-nowrap">
                      {f.original_path} → {f.path}
                    </span>
                  ) : (
                    <PathLabel path={f.path} className="select-text" />
                  )}
                </div>
              );
            })}
          </div>
        ),
      )}
    </>
  );
}
