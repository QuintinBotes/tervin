/**
 * What Tervin may say about where a Thread's edits land.
 *
 * A Thread gets a git worktree of its own by default, which is the thing that lets two
 * agents edit one repository at once. That is invisible from the outside: the timeline
 * looks the same either way, and the difference only shows up afterwards, in a branch
 * nobody was told about or in a file that changed under the editor. So both cases are
 * said on the surfaces that show the Thread, in the same place the directory already is.
 *
 * Two sentences rather than one, and always both. The first is what is true — a
 * worktree on a named branch, or the project's own tree. The second is what that means
 * when the Thread stops, which is the half a user otherwise discovers by losing work or
 * by finding a checkout they did not make.
 *
 * The honesty rule bites in one specific place. Tervin knows where it *put* the Thread;
 * the runtime reports where it is *actually working*, and those can differ — a resumed
 * session, an agent that was handed a different directory, an adapter that answers with
 * the project root. When they disagree, the note says they disagree instead of repeating
 * the claim: "Tervin cut a worktree" and "the agent's edits are isolated" are different
 * statements, and only the first is Tervin's to make on its own.
 */

import type { Isolation, ThreadPlacement } from "./api";

/** What one surface needs to say where a Thread is working, in the space it has. */
export interface PlacementNote {
  /** What is true about where the edits land. */
  claim: string;
  /** What it means when the Thread stops, or — when the two sides disagree — why. */
  detail: string;
  /**
   * The same fact in the width a Deck row has for it: a branch name, or two words.
   *
   * Deliberately not a sentence. The Deck is where Threads are compared, so this sits
   * beside the directory on the row's second line rather than in a column of its own,
   * which a fourth fixed column would take out of the summary beside it.
   */
  marker: string;
  /**
   * The placement's own tier, read from its field and never from the directory's shape:
   * `null` for the shared arm, which Tervin did not isolate.
   */
  tier: Isolation | null;
  /** The runtime says it works outside the directory Tervin put it in. */
  disagrees: boolean;
}

/** A path with its `.`, `..` and empty parts worked out. */
function resolved(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return `/${parts.join("/")}`;
}

/**
 * Whether the runtime's own directory is inside the one Tervin put it in.
 *
 * A runtime that reported nothing counts as agreement: Tervin launched the agent in the
 * worktree and nothing has contradicted that, which is not the same as a contradiction.
 * Compared as a path prefix on a separator boundary, so a sibling directory whose name
 * merely starts with the worktree's — `thr_abc` and `thr_abcdef` under the same root —
 * is outside it rather than inside.
 */
function inside(directory: string, reported: string | null): boolean {
  if (!reported) return true;
  const root = resolved(directory);
  const cwd = resolved(reported);
  return cwd === root || cwd.startsWith(root === "/" ? root : `${root}/`);
}

/**
 * Say where a Thread works, or say nothing.
 *
 * `null` for a Thread Tervin did not start in this session — one observed in a pane,
 * or one from before a restart. There is no placement to report, and inventing one
 * from the shape of the directory would be a claim about a checkout nobody watched
 * being made.
 *
 * `reportedCwd` is the runtime's own answer, from `SessionMetadata`, and it is passed
 * in rather than looked up so this stays a function of what both sides said.
 */
export function placementNote(
  placement: ThreadPlacement | null | undefined,
  reportedCwd: string | null | undefined,
): PlacementNote | null {
  if (!placement) return null;

  if (placement.kind === "shared") {
    if (!inside(placement.path, reportedCwd ?? null)) {
      return {
        claim: `Tervin started this Thread in ${placement.path}, and the runtime reports working in ${reportedCwd} instead.`,
        detail: "Those disagree, so Tervin does not say which files its edits land in.",
        marker: "shared tree",
        tier: null,
        disagrees: true,
      };
    }
    return {
      claim:
        "Editing the project directory directly. Another Thread editing the same files will conflict.",
      // Tervin's own reason, not one written here: sharing happens because it was asked
      // for, because the directory is not a repository, because the repository has no
      // commits, or because git refused — and those want four different sentences.
      detail: placement.reason,
      marker: "shared tree",
      tier: null,
      disagrees: false,
    };
  }

  const { worktree } = placement;
  if (!inside(worktree.path, reportedCwd ?? null)) {
    return {
      claim: `Tervin cut this Thread a worktree on ${worktree.branch}, and the runtime reports working in ${reportedCwd} instead.`,
      detail:
        "Those disagree, so Tervin does not claim this Thread's edits are isolated from your own tree.",
      marker: "not in its worktree",
      tier: placement.tier,
      disagrees: true,
    };
  }

  return {
    claim: `Working in its own worktree on ${worktree.branch}. Uncommitted changes are kept when this Thread stops.`,
    // The thing the spec does not mention and a user otherwise discovers the hard way:
    // `git worktree add` checks out a commit, so whatever is uncommitted in the tree
    // they are looking at is not in the tree the agent is reading.
    detail: "It was checked out at HEAD, so work you have not committed is not in it.",
    marker: worktree.branch,
    tier: placement.tier,
    disagrees: false,
  };
}
