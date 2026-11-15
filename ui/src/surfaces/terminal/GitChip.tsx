/**
 * The branch, and whether the working tree is clean.
 *
 * Two facts and no more, which is what separates this from the status bar's branch slot
 * one band down: that one carries ahead, behind and a half-finished rebase, and this one
 * deliberately does not. `railGitHasNews` is where the division is argued; the short form
 * is that the chrome names the branch and the bar under the well says how it stands.
 *
 * **`[!?]` rather than a count.** The design's own glyph, and it is the porcelain's:
 * `!` is what `git status --short` prints for a modified file and `?` for an untracked
 * one, so the mark reads as *there is work here* to somebody who already reads git's
 * output, and as a mark to everybody else. It replaced an amber dot and a number, which
 * was a count of changed files also drawn in Review's rail badge and in the status bar,
 * three renderings of one number in one window.
 *
 * **Drawn only while the focused pane is somewhere the status describes.** `gitStatus` is
 * the *project's*, and a pane that has walked out of the project with `cd ~` is not in the
 * repository this names, and `focusedPaneIsInProject` is the one derivation of that, in
 * `App.tsx`, because the status bar reads it too.
 *
 * A control rather than the design's readout: pressing it opens Review. The design draws a
 * static box, and dropping the press would remove the only pointer route from the chrome
 * to the diff of what the branch has on it. That is the one deviation here and it costs
 * nothing a reader can see except a hover state.
 */

import { Button, IconBranch } from "../../design/glow";
import { focusedPaneIsInProject } from "../../App";
import { useWorkspace } from "../../lib/store";

export function GitChip() {
  const s = useWorkspace();
  const git = focusedPaneIsInProject(s) ? s.gitStatus : null;
  if (!git) return null;

  // "no branch" rather than an empty box: a repository mid-`rebase` has a detached HEAD
  // and a fresh `git init` has a branch nothing has committed to, and both are states a
  // reader should be able to tell from "Tervin has not looked".
  const branch = git.detached ? "detached" : (git.branch ?? "no branch");

  return (
    <Button
      variant="ghost"
      size="band"
      // It gives way: a branch name is the one thing in this control that can be any
      // length, and the glyph and the dirty mark beside it never shrink.
      shrink
      testId="git-chip"
      title={[
        branch,
        git.dirty ? "Working tree dirty" : "Working tree clean",
        "Opens Review.",
      ].join("\n")}
      onClick={() => s.setSurface("review")}
    >
      <IconBranch size={12} />
      <span className="mono truncate glow-topbar-branch" data-testid="git-chip-branch">
        {branch}
      </span>
      {git.dirty && (
        // Amber and a glyph, never amber alone: colour as the only statement of a state is
        // on the instant-reject list, and the three characters are readable in monochrome.
        <span className="mono tone-amber" data-testid="git-chip-dirty" title="Working tree dirty">
          [!?]
        </span>
      )}
    </Button>
  );
}
