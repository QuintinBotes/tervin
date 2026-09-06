/**
 * Git status.
 *
 * Reports the repository as git itself would, including the state that changes
 * what a commit means — a rebase or merge in progress is surfaced prominently
 * rather than hidden behind a changed-file count.
 */

import { useEffect } from "react";
import * as api from "../lib/api";
import { markerFor } from "../lib/changekind";
import { describeError, useWorkspace } from "../lib/store";
import { MARKER_COLUMN, PathLabel } from "../lib/pathlabel";

export function GitPanel() {
  const s = useWorkspace();
  const git = s.gitStatus;

  useEffect(() => {
    void s.refreshGit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!git) {
    return <div className="empty">This project is not a git repository.</div>;
  }

  const groups: [string, api.FileStatus[]][] = [
    ["Conflicted", git.files.filter((f) => f.stage === "conflicted")],
    ["Staged", git.files.filter((f) => f.stage === "staged" || f.stage === "both")],
    ["Unstaged", git.files.filter((f) => f.stage === "unstaged" || f.stage === "both")],
    ["Untracked", git.files.filter((f) => f.stage === "untracked")],
  ];

  return (
    <div className="col" style={{ minHeight: 0 }}>
      {/* The panel inset, so the branch, the group headers and the paths under them all
          start on the same edge as the `Repository` label in the header above. */}
      <div style={{ padding: "var(--sp-4) var(--sp-6)", borderBottom: "1px solid var(--tervin-line)" }}>
        <div className="row" style={{ gap: "var(--sp-2)" }}>
          {/* A branch is a name the user chose, drawn in the face names are drawn in.
              It was a `<strong>`, which is the user agent's `bolder` against a 400 body
              and computes to 700 — a weight no bundled file provides, so it was being
              synthesised. 600 is the top of this product's scale. */}
          <span className="mono truncate" style={{ fontWeight: 600 }}>
            {git.detached ? "detached HEAD" : (git.branch ?? "no branch")}
          </span>
          {git.upstream && <span className="meta">→ {git.upstream}</span>}
          <div className="grow" />
          {git.ahead > 0 && <span className="chip tabular">↑{git.ahead}</span>}
          {git.behind > 0 && <span className="chip tabular">↓{git.behind}</span>}
        </div>

        {git.operation_in_progress && (
          <div
            className="row"
            style={{
              marginTop: "var(--sp-2)",
              padding: "var(--sp-2)",
              border: "1px solid var(--tervin-amber)",
              borderRadius: "var(--radius-button)",
              gap: "var(--sp-2)",
            }}
          >
            <span className="dot dot-amber" aria-hidden="true" />
            <span className="meta">
              {git.operation_in_progress}. Committing now means something different
              from a normal commit.
            </span>
          </div>
        )}

        {git.head_sha && (
          <div className="meta mono" style={{ marginTop: "var(--sp-2)" }}>
            {git.head_sha.slice(0, 12)}
          </div>
        )}
      </div>

      {groups.map(([label, files]) =>
        files.length === 0 ? null : (
          <div key={label}>
            <div
              className="row meta"
              style={{
                padding: "var(--sp-2) var(--sp-6)",
                background: "var(--tervin-bg)",
                gap: "var(--sp-2)",
              }}
            >
              <span className="grow">
                {label} · {files.length}
              </span>
              {/* The inline rung: these sit in a band that is one line of text tall,
                  which is what `.btn-xs` is for and what the default rung would burst. */}
              {label === "Unstaged" && (
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() =>
                    void api
                      .gitStage(files.map((f) => f.path))
                      .then(() => s.refreshGit())
                      .catch((e) => s.pushNotice(describeError(e)))
                  }
                >
                  Stage all
                </button>
              )}
              {label === "Staged" && (
                <button
                  className="btn btn-xs btn-ghost"
                  onClick={() =>
                    void api
                      .gitUnstage(files.map((f) => f.path))
                      .then(() => s.refreshGit())
                      .catch((e) => s.pushNotice(describeError(e)))
                  }
                >
                  Unstage all
                </button>
              )}
            </div>
            {files.map((f) => {
              const kind = f.worktree_change ?? f.index_change ?? "modified";
              return (
                <div
                  key={`${label}-${f.path}`}
                  className="row"
                  style={{ padding: "var(--sp-1) var(--sp-6)", gap: "var(--sp-2)" }}
                  title={f.original_path ? `${f.original_path} → ${f.path}` : f.path}
                >
                  {/* The change marker, at the width and in the vocabulary the Review
                      tree and the inspector both use. This column derived its own letter
                      by uppercasing the first character of the kind, which drew `U` for
                      both `untracked` and `unmerged` — a file nobody has added and a
                      file with conflict markers in it, on the same surface. */}
                  <span className="meta tabular" style={{ width: MARKER_COLUMN, flex: "none" }} title={kind}>
                    {markerFor(kind)}
                  </span>
                  {f.original_path ? (
                    // A rename is two paths and one statement, so it is not split: the
                    // arrow is what carries the meaning and a name kept whole on either
                    // side of it would be two labels rather than one sentence.
                    <span className="mono truncate grow" style={{ fontSize: "var(--text-meta)" }}>
                      {f.original_path} → {f.path}
                    </span>
                  ) : (
                    <PathLabel path={f.path} className="selectable" />
                  )}
                </div>
              );
            })}
          </div>
        ),
      )}

      <div className="meta" style={{ padding: "var(--sp-4) var(--sp-6)" }}>
        Tervin never commits on your behalf. Use the terminal to commit, and the
        Review tab to inspect exactly what changed first.
      </div>
    </div>
  );
}
