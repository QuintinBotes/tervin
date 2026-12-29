/**
 * What a pane's header says about the pane, as functions of the store.
 *
 * These are the status bar's fields that describe one pane (the agent's state, where its
 * edits land, the mode it reports, the branch), moved to the header of the pane they
 * describe when the bar under the well was removed (spec 048, phase 3).
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { placementNote, type PlacementNote } from "../../lib/placement";
import { type ThreadView, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { deckGroup, threadStatus } from "../../lib/threadstate";
import type { GlyphState } from "../../design/tervin/StateGlyph";

/**
 * Where the Thread's edits land, in two words, or nothing.
 *
 * "Project directory" rather than "Shared": there is no column heading here to supply the
 * subject. "Worktree" only where Tervin cut one, the Thread is this window's own, and the
 * runtime has not reported working somewhere else: a "Worktree" over an agent editing the
 * tree you are looking at is the most expensive thing this field could get wrong. The
 * isolated tier is named by the placement's own `tier` (spec 008), so a container launch
 * reads "Container" rather than "Worktree".
 */
export function isolationOf(
  thread: ThreadView | null,
): { tier: string; note: PlacementNote; path: string } | null {
  const placement = thread?.placement ?? null;
  const placed = placementNote(placement, thread?.info?.metadata?.cwd);
  if (!placement || !placed) return null;
  if (placement.kind === "shared") {
    return { tier: t("panefacts.projectDirectory"), note: placed, path: placement.path };
  }
  return placed.marker === placement.worktree.branch
    ? { tier: t(`agents.isolation.${placement.tier}`), note: placed, path: placement.worktree.path }
    : null;
}

/**
 * The mode the running session reports, never the one the next Thread will start in.
 *
 * Resolved through the modes that session listed, the expression `ModePicker` uses, so the
 * header cannot disagree with the control. Null where the session reported none.
 */
export function modeOf(thread: ThreadView | null): { name: string; description: string } | null {
  const meta = thread?.info?.metadata;
  const id = meta?.permission_mode ?? thread?.permissions?.mode ?? "";
  if (!id) return null;
  const mode = meta?.modes?.find((m) => m.id === id);
  return mode
    ? { name: mode.name.toLowerCase(), description: mode.description ?? mode.name }
    : { name: id, description: t("panefacts.theModeThisSessionReports") };
}

/**
 * The agent's state as a glyph, from the one partition every count reads.
 *
 * Null for `idle` and `unknown`: neither is something happening, and a glyph for a state
 * Tervin cannot read would be a claim. The header then draws the agent's name alone.
 */
export function agentGlyph(thread: ThreadView, pending: api.ApprovalRequest[]): GlyphState | null {
  switch (deckGroup(thread.state)) {
    case "working":
      return "running";
    case "waiting":
      return pending.some((r) => r.thread_id === thread.id) ? "waitingApproval" : "waitingAnswer";
    case "failed":
      return thread.state === "failed" ? "failed" : "stopped";
    case "done":
      return "finished";
    case "idle":
      return null;
  }
}

/** The status line of `threadStatus`, for the agent's tooltip. */
export function agentNote(thread: ThreadView, pending: api.ApprovalRequest[]): {
  note: string;
  enforceable: boolean;
} {
  const status = threadStatus(thread, pending);
  return { note: status.note ?? status.label, enforceable: status.enforceable };
}

/**
 * One `git_status` answer per directory, re-asked whenever the project's own status is.
 *
 * Keyed by the project's status object, which `refreshGit` replaces on every refresh, so a
 * pane's branch is refreshed exactly where the project's is and two panes in one directory
 * share one call.
 */
const answers = new Map<string, { token: unknown; answer: Promise<api.RepoStatus | null> }>();

function statusFor(cwd: string, token: unknown): Promise<api.RepoStatus | null> {
  const hit = answers.get(cwd);
  if (hit && hit.token === token) return hit.answer;
  // A refusal is an answer: the host reads git only inside the open project, so a pane
  // outside it draws no branch rather than a guess.
  const answer = Promise.resolve()
    .then(() => api.gitStatus(cwd))
    .then((status) => status ?? null)
    .catch(() => null);
  answers.set(cwd, { token, answer });
  return answer;
}

/**
 * The status of the repository this pane's directory is in, or null.
 *
 * Null for a remote pane, whose directory is on another machine, and for any directory git
 * did not answer for.
 */
export function usePaneRepo(cwd: string, remote: boolean): api.RepoStatus | null {
  const token = useWorkspace((s) => s.gitStatus);
  const [read, setRead] = useState<{ cwd: string; status: api.RepoStatus | null } | null>(null);
  useEffect(() => {
    if (!cwd || remote) return;
    let live = true;
    void statusFor(cwd, token).then((status) => {
      if (live) setRead({ cwd, status });
    });
    return () => {
      live = false;
    };
  }, [cwd, remote, token]);
  return !remote && read?.cwd === cwd ? read.status : null;
}

/** What the branch is and how it stands, one fact per line, for the branch's tooltip. */
export function gitRailTitle(git: api.RepoStatus): string {
  return [
    git.detached ? t("panefacts.detachedHead") : t("panefacts.onBranch", { branch: git.branch ?? t("panefacts.noBranch") }),
    git.ahead > 0 ? t("panefacts.aheadOfTheUpstream", { ahead: git.ahead }) : null,
    git.behind > 0 ? t("panefacts.behindIt", { behind: git.behind }) : null,
    git.operation_in_progress ? t("panefacts.aIsInProgress", { operationInProgress: git.operation_in_progress }) : null,
  ]
    .filter(Boolean)
    .join("\n");
}

function shortenPath(path: string): string {
  if (!path) return "";
  const parts = path.split("/").filter(Boolean);
  return parts.length <= 2 ? path : `…/${parts.slice(-2).join("/")}`;
}

/**
 * The focused pane's directory as one line of rail, and what it is to the open project.
 *
 * The root follows the focused pane and resolves to the *enclosing repository*, so the
 * two are equal only at the top of a tree: below it the rail names a directory nothing
 * else in the window names, which is the one place spec 36 requires that to be legible
 * as a different fact rather than as a contradiction.
 *
 * `shortenPath` alone cannot carry it. `…/crates/parser` names no project, and the same
 * two segments under a second checkout produce the same line — which is exactly the
 * confusion the spec exists for. A directory inside the root is drawn from the root's
 * own name down instead, `tervin/crates/parser`, which says which tree the tail hangs
 * from and still spends no width on the leading directories the user already knows. The
 * elision is `shortenPath`'s rule kept — the last two segments — because `.truncate`
 * takes the *end* of a line, and the end is the segment that says which directory this
 * is.
 *
 * The `title` is the absolute path and then the relationship in a sentence, since the
 * whole path is what this slot is for. A remote pane gets neither the relative form nor
 * the sentence: its directory is a path on the other machine, and resolving it against
 * this machine's project root would answer about a tree nobody is in — the reason
 * `followFocusedPane` refuses to ask the question at all for a remote pane.
 */
export function railDirectory(
  cwd: string | null,
  root: string | null,
  remote: boolean,
): { text: string; title: string } {
  // A pane with no directory of its own falls back to the project root, which is the
  // only directory the window can honestly say the next command runs in.
  const where = cwd ?? root;
  if (!where) return { text: "", title: t("panefacts.noDirectory") };
  if (remote || !root) return { text: shortenPath(where), title: where };
  if (where === root) return { text: shortenPath(where), title: t("panefacts.theProjectRoot", { where }) };
  // The trailing separator is what makes this containment rather than a prefix match:
  // `/src/tervin-testbed` starts with `/src/tervin` and is a different repository.
  if (!where.startsWith(`${root}/`)) {
    // Ordinary rather than an error, and said without colour for that reason: the host
    // refuses to re-root the window at `/`, at the home directory, or inside a worktree
    // it cut for a Thread, and a pane in one of those keeps the project it came from.
    return { text: shortenPath(where), title: t("panefacts.outsideTheProjectRoot", { where, root }) };
  }
  const inside = where
    .slice(root.length + 1)
    .split("/")
    .filter(Boolean);
  const name = root.split("/").filter(Boolean).pop() ?? root;
  const tail = inside.length > 2 ? ["…", ...inside.slice(-2)] : inside;
  return {
    text: [name, ...tail].join("/"),
    title: t("panefacts.insideTheProjectRoot", { where, root }),
  };
}
