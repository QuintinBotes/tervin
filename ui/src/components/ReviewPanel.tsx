/**
 * Tervin Review: diffs, with hunk-level accept and revert.
 *
 * Unified and side-by-side are two renderings of the same parsed hunk data, so a
 * link from a timeline event to an exact hunk resolves identically in both. Which of
 * the two is showing lives in the store and is persisted — this panel is unmounted
 * every time the user leaves Review, so a local `useState` lost the choice on the way
 * out and back, never mind across a restart.
 *
 * Reverting is a destructive edit to the working tree, so it is confirmed and
 * always states the rollback path — never applied on a single click.
 *
 * **Which tree is a question this surface has to ask.** A Thread gets a worktree of its
 * own by default, so the checkout an agent edits is not the project's, and Review read
 * only the project's. The result was the surface whose whole job is showing what an
 * agent changed drawing an empty list under a sentence promising that agent edits would
 * appear in it, with nothing on screen saying the edits were in another checkout. So the
 * tree is chosen here and travels with every call — the diff, the attribution, and the
 * hunk that gets staged, because a hunk applied to the tree the diff did *not* come from
 * is the one failure git would happily accept.
 *
 * What can be chosen is what Rust will read: a worktree this process still holds for a
 * Thread. One kept from an earlier run is on disk and in no registry, so it is named as
 * a leftover rather than offered — the confinement is the registry and not the shape of
 * the path, and this surface does not get to argue with it.
 *
 * ## Where the changed-file list sits
 *
 * Beside the diff, in a `--review-tree-w` column, with the attribution at its foot —
 * the arrangement the design brief and the reference build both draw. It used to be a
 * 180px band above the diff, which spent the axis the diff is read down to show seven
 * rows of the axis it could have spared. Below `NARROW` the surface has one column for
 * everything, and there the list docks above the diff at `--review-dock-h` instead;
 * both numbers and the argument for which axis each is spent on are at the tokens.
 */

import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";

/**
 * How many leftover worktrees are listed by path before the rest become a count.
 *
 * Six is two more than anyone has open Threads at once, so the ordinary case lists
 * every one of them; past that the list stops being read and the number is the
 * information. Nothing is unreachable beyond it — `git worktree list` in the project
 * prints the whole set, and the line below says so.
 */
const LISTED_LEFTOVERS = 6;

export function ReviewPanel({ narrow = false }: { narrow?: boolean }) {
  const s = useWorkspace();
  const [mode, setMode] = useState<api.DiffMode>("working_tree");
  /**
   * The working tree being reviewed: a Thread's worktree, or `null` for the project's.
   *
   * Local, like the scope beside it, and for the same reason: it is about one visit to
   * this surface. It is also not a preference to remember — a worktree is gone once its
   * Thread ends clean, and restoring a selection that names a directory that no longer
   * exists would open Review on an error.
   */
  const [root, setRoot] = useState<string | null>(null);
  /**
   * Thread worktrees still on disk. `null` is "not read", which is not "there are none":
   * a failed call must not draw the sentence that says nothing accumulated.
   */
  const [worktrees, setWorktrees] = useState<api.KeptWorktree[] | null>(null);
  // The rendering choice is the store's, not this component's. Everything else here is
  // about one visit to the surface — which scope is showing, which file is selected —
  // and is meant to be forgotten on the way out; how someone reads a diff is not.
  const side = s.diffSideBySide;
  const [diffs, setDiffs] = useState<api.FileDiff[]>([]);
  // Which file is open is the store's too, and for a different reason from the
  // rendering: the inspector's changed-file footer selects a file *and* switches
  // surface, so this panel mounts with a selection already made. Held locally, it would
  // mount showing the first file in the list instead of the one that was clicked.
  const selected = s.reviewFile;
  const [loading, setLoading] = useState(false);
  // `null` is "not read", which is not the same as "nothing is attributed" and must not
  // render as it: a failed call that drew "no Thread reported changing this file" under
  // every path would be a claim Tervin never checked.
  const [attribution, setAttribution] = useState<api.PathAttribution[] | null>(null);

  async function load() {
    setLoading(true);
    try {
      let next = await api.gitDiff(mode, undefined, root ?? undefined);
      // Read when the answer arrives rather than from the closure this started in: the
      // selection can be made while the call is in flight — by the inspector, or by a
      // click on the tree — and a stale copy would overwrite it with the first file.
      const current = useWorkspace.getState().reviewFile;
      if (current && !next.some((d) => d.path === current)) {
        // Asked for by name before giving up on it. The inspector's changed-file footer
        // promises *this* file, and the list can legitimately not carry it: the untracked
        // listing is bounded, and a file can change between the status read and this one.
        // Falling straight through to `next[0]` is what made that promise a lie — Review
        // opened someone else's diff and said nothing.
        const one = await api.gitDiff(mode, current, root ?? undefined);
        if (one.length > 0) {
          next = [...next, ...one];
        } else {
          // Said rather than substituted. Two ordinary causes — the change was committed
          // or reverted while the user was elsewhere, and a scope that does not contain
          // it — and the sentence covers both without picking one.
          s.pushNotice(
            `${current} has no change in this scope. Review is showing what does.`,
          );
        }
      }
      setDiffs(next);
      const selected = useWorkspace.getState().reviewFile;
      if (!selected || !next.some((d) => d.path === selected)) {
        s.setReviewFile(next[0]?.path ?? null);
      }
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setLoading(false);
    }

    // Its own call and its own failure: a diff Tervin can show but cannot attribute is
    // still worth showing, and the reverse is not true.
    try {
      // The same tree the diff came from. A claim recorded inside one checkout is not a
      // claim about another checkout's copy of the same file.
      setAttribution(await api.reviewAttribution(root ?? undefined));
    } catch (e) {
      setAttribution(null);
      s.pushNotice(describeError(e));
    }

    // Third call, third failure: which trees exist is what the scope picker offers and
    // what the leftovers line reports, and neither is a reason to withhold a diff.
    try {
      setWorktrees(await api.threadWorktrees());
    } catch (e) {
      setWorktrees(null);
      s.pushNotice(describeError(e));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, root]);

  const active = diffs.find((d) => d.path === selected);
  // Split on what Tervin may actually read. `in_use` is the registry answering, which is
  // the same check Rust applies to the directory — so an option that is offered is an
  // option that works, and the rest are stated instead of being offered and refused.
  const readable = (worktrees ?? []).filter((w) => w.in_use);
  const leftovers = (worktrees ?? []).filter((w) => !w.in_use);
  const chosen = readable.find((w) => w.path === root) ?? null;

  // A tree stops being readable the moment its Thread ends: the registry is what the git
  // commands accept, and a Thread that ended clean took the checkout with it. Said and
  // stepped back rather than left pointing at a directory every call now refuses, which
  // would read as Review breaking rather than as the Thread having finished.
  useEffect(() => {
    if (!root || worktrees === null || chosen) return;
    setRoot(null);
    s.pushNotice(
      "That Thread's worktree is no longer open. Review is showing the project tree.",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, worktrees, chosen]);

  return (
    // `width: 100%` and `minWidth: 0` are load-bearing: this renders as a flex item,
    // and a flex item with no width sizes to its content — which left the right-hand
    // half of the surface empty.
    <div className="col" style={{ height: "100%", minHeight: 0, width: "100%", minWidth: 0 }}>
      {/* The surface's own header, at the one height every panel header in the product
          is: the Repository column beside it is a `.panel-header` too, and the two used
          to meet at 38px by arithmetic — 6px of padding around a 26px button — rather
          than by decision. */}
      <div className="panel-header">
        <select value={mode} onChange={(e) => setMode(e.target.value as api.DiffMode)} aria-label="Diff scope">
          <option value="working_tree">All uncommitted</option>
          <option value="unstaged">Unstaged</option>
          <option value="staged">Staged</option>
        </select>
        {/* Only when there is a second tree to choose. A picker with one option is a
            control that says nothing, and the empty state below says what the project
            tree is showing anyway. */}
        {readable.length > 0 && (
          <select
            value={root ?? ""}
            onChange={(e) => {
              setRoot(e.target.value || null);
              // The file open in one tree is not the file to open in another, and
              // carrying the selection across produced a diff request for a path that
              // was not in the new list.
              s.setReviewFile(null);
            }}
            aria-label="Working tree"
            // `review-tree` is this picker and not the changed-file column, which is
            // `review-files` and wears `.review-tree`. Two names one letter apart, kept
            // because both are what their thing is called: a *working* tree is a
            // checkout, and the tree in the layout is a list of files.
            data-testid="review-tree"
            title="Which checkout to review: the project's, or the one a Thread is editing"
          >
            <option value="">Project tree</option>
            {readable.map((w) => (
              <option key={w.path} value={w.path} title={w.path}>
                {w.branch}
                {w.uncommitted !== null && ` · ${w.uncommitted} changed`}
              </option>
            ))}
          </select>
        )}
        {/*
          Labelled with the rendering it switches to, not the one already on screen.
          A button that names the current state reads as a state, and the diff below it
          is already showing which one that is.
        */}
        <button className="btn" onClick={() => s.setDiffSideBySide(!side)}>
          {side ? "Unified" : "Side by side"}
        </button>
        <div className="grow" />
        {/* The ellipsis keeps the button from changing width mid-read, and it is the
            whole of what the control says while a read is in flight — which leaves a
            screen reader announcing "button, horizontal ellipsis". The name is carried
            separately so the glyph can stay. */}
        <button
          className="btn btn-ghost"
          aria-label={loading ? "Refreshing" : "Refresh"}
          onClick={() => void load()}
          disabled={loading}
        >
          {loading ? "…" : "Refresh"}
        </button>
      </div>

      {/* Worktrees Tervin cut and cannot read, said where the trees are chosen.
          Never forcing a removal means these outlive the process that made them, so
          the alternative to naming them is a user finding a pile of checkouts and a
          row of `tervin/*` branches with nothing that ever mentioned either. */}
      {leftovers.length > 0 && <Leftovers worktrees={leftovers} />}

      {/* Where this is a diff *of*, said out loud when the pane has walked out of it.
          Reported as "the review pane is stuck on the last loaded": a `cd ~` left every
          row below describing the project that was open, which is not stale — Review is
          the project's diff and the project did not move — but it is unreadable, because
          nothing on the surface said which directory the rows belong to while the shell
          an inch away was somewhere else.

          The project deliberately does not follow a pane into `~`: `project_root_for` in
          `state.rs` declines a cwd at or above the home directory, because rooting the
          project there means indexing the whole account and, on macOS, asking for Photos
          and Music access from a terminal. So the honest answer is not to repoint Review
          but to name what it is showing and say the pane is elsewhere. */}
      <PaneElsewhere />

      {diffs.length === 0 ? (
        <div className="empty" data-testid="review-empty">
          {emptyStateFor(chosen, readable)}
        </div>
      ) : (
        // A row when the tree stands beside the diff, a column when it docks above it.
        // `.row-stretch` rather than `.row`, because a column of files and a column of
        // hunks both want the whole height rather than to be centred in it.
        <div className={narrow ? "col grow" : "row-stretch grow"} style={{ minHeight: 0 }}>
          <div className={narrow ? "review-dock" : "review-tree"} data-testid="review-files">
            <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
              {diffs.map((d) => (
                <button
                  key={d.path}
                  className="list-row"
                  aria-selected={d.path === selected}
                  onClick={() => s.setReviewFile(d.path)}
                  title={d.path}
                  style={{
                    // `.list-row`'s own 12 is the gap between a control and its label;
                    // this row is three fields of one string and reads as one thing.
                    gap: "var(--sp-2)",
                  }}
                >
                  <span
                    className="meta tabular"
                    style={{ width: MARKER_COLUMN, flex: "none" }}
                    title={d.kind}
                  >
                    {markerFor(d.kind)}
                  </span>
                  <PathLabel path={d.path} />
                  {d.binary ? (
                    <span className="meta" style={{ flex: "none" }}>
                      binary
                    </span>
                  ) : (
                    <span className="meta tabular" style={{ flex: "none" }}>
                      <span className="tone-green">+{d.added_lines}</span>{" "}
                      <span className="tone-red">−{d.removed_lines}</span>
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* At the foot of the list rather than between the list and the diff: the
                claim is about the file that is selected above it, and a band across the
                whole surface read as a claim about the diff under it. */}
            {active && attribution && (
              <Attribution
                mode={mode}
                claim={attribution.find((a) => a.path === active.path) ?? null}
              />
            )}
          </div>

          <div className="grow" style={{ overflow: "auto", minHeight: 0, minWidth: 0 }}>
            {!active ? (
              <div className="empty">Select a file to see its diff.</div>
            ) : active.binary ? (
              <div className="empty">
                {active.path} is a binary file. Tervin shows that it changed rather
                than rendering an empty diff.
              </div>
            ) : (
              active.hunks.map((hunk, i) => (
                <HunkView
                  key={`${active.path}-${i}`}
                  path={active.path}
                  hunk={hunk}
                  index={i}
                  mode={mode}
                  root={root}
                  sideBySide={side}
                  onApplied={() => void load()}
                />
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * What an empty list means, which depends on which tree produced it.
 *
 * The sentence this replaced said agent edits would appear here, and after Threads
 * were given worktrees of their own that was false in the default arrangement: the
 * agents were editing a checkout Review never read, and the surface said nothing about
 * it. Copy that promises a capability the code no longer has is the honesty rule failing
 * in the direction that costs the most, because the reader has no way to tell.
 */
function emptyStateFor(chosen: api.KeptWorktree | null, readable: api.KeptWorktree[]): string {
  if (chosen) {
    return (
      `No uncommitted changes in ${chosen.branch}. This is the checkout that Thread edits; ` +
      `work it has committed to the branch is not uncommitted and is not shown here.`
    );
  }

  const changed = readable.filter((w) => (w.uncommitted ?? 0) > 0).length;
  if (changed > 0) {
    return (
      `No uncommitted changes in the project tree. ${changed} Thread worktree` +
      `${changed === 1 ? " has changes of its own" : "s have changes of their own"} — choose ` +
      `one above to review them. Tervin never commits on your behalf.`
    );
  }
  return (
    "No uncommitted changes in the project tree. A Thread edits a worktree of its own " +
    "unless it was started with the project directory shared, so an agent's changes " +
    "appear here only when that worktree is chosen above. Tervin never commits on your behalf."
  );
}

/**
 * Thread worktrees on disk that this Review cannot open.
 *
 * They exist because Tervin never passes `--force`: a Thread that ended with uncommitted
 * work keeps its whole checkout, and that checkout outlives the process that made it. The
 * git commands accept a directory the running process still holds for a Thread, so one
 * from an earlier session is readable by git and not by Tervin — and the honest thing is
 * to name it and the command that removes it, not to offer a control that would be
 * refused.
 */
/**
 * One line, drawn only while the focused pane is outside the project Review is showing.
 *
 * Silent in the ordinary case, which is the whole design: a banner that is always there
 * is furniture, and this one exists to answer a question a reader only has when the two
 * halves of the window disagree.
 */
function PaneElsewhere() {
  const s = useWorkspace();
  const paneId = s.tabs.find((x) => x.id === s.activeTabId)?.activePaneId ?? null;
  const paneCwd = paneId ? (s.panes[paneId]?.cwd ?? null) : null;
  const root = s.environment?.project_root ?? null;
  if (!paneCwd || !root) return null;
  if (paneCwd === root || paneCwd.startsWith(`${root}/`)) return null;

  return (
    <div
      className="meta selectable"
      data-testid="review-pane-elsewhere"
      style={{
        flex: "none",
        padding: "var(--sp-1) var(--sp-3)",
        borderBottom: "1px solid var(--tervin-line)",
      }}
    >
      Showing <span className="mono">{root}</span>, which is the open project. The focused
      pane is at <span className="mono">{paneCwd}</span> — outside it, so nothing below
      describes that directory. Open it as a project from the palette to review it here.
    </div>
  );
}

function Leftovers({ worktrees }: { worktrees: api.KeptWorktree[] }) {
  const shown = worktrees.slice(0, LISTED_LEFTOVERS);
  const rest = worktrees.length - shown.length;

  return (
    <div
      className="col selectable"
      data-testid="review-leftovers"
      style={{
        flex: "none",
        gap: "var(--sp-1)",
        padding: "var(--sp-1) var(--sp-3)",
        borderBottom: "1px solid var(--tervin-line)",
      }}
    >
      <div className="meta">
        {worktrees.length} Thread worktree{worktrees.length === 1 ? "" : "s"} from an earlier
        session {worktrees.length === 1 ? "is" : "are"} still on disk. Tervin kept{" "}
        {worktrees.length === 1 ? "it" : "them"} rather than discard uncommitted work, and
        does not read {worktrees.length === 1 ? "it" : "them"} here. Remove one with{" "}
        <code className="mono">git worktree remove</code>.
      </div>
      {shown.map((w) => (
        <div key={w.path} className="meta mono truncate" title={w.path}>
          {w.branch}
          {w.uncommitted !== null && ` · ${w.uncommitted} changed`} · {w.path}
        </div>
      ))}
      {rest > 0 && (
        <div className="meta">
          {rest} more; <code className="mono">git worktree list</code> prints all of them.
        </div>
      )}
    </div>
  );
}

/**
 * Who changed the file on screen, and who else did.
 *
 * The mockup's sentence — "Uncommitted. Authored by Claude Code in thread 3f2a." — and
 * the two things it must not be read as saying.
 *
 * The first is *the same file, not the same region*. `patch.applied` carries a path and
 * no line ranges; only `patch.proposed` has an optional unified diff, and only two of
 * the four adapters emit one. Line-level attribution is therefore not derivable, and an
 * overlap line that said "the same lines" would be inventing the part Tervin cannot see.
 *
 * The second is *no author is not this author*. Two ordinary causes, and the one that is
 * now the common one is named first: a Thread working in a worktree of its own recorded a
 * path in *that* checkout, and the project tree's copy of the same file is a different
 * file it never touched — which is what
 * `a_change_inside_a_threads_own_worktree_is_not_a_change_to_the_project_tree` pins down.
 * The other is a file changed through a shell command, or by a Tier 3 pane Tervin can
 * only watch, which produces no attribution event at all. Naming a single cause left the
 * reader concluding the agent had bypassed its edit tool and that Tervin's event stream
 * was incomplete, when the events exist and were declined for this tree. Naming whichever
 * Thread was running would be a guess printed as a record, so the absence is stated
 * instead.
 *
 * There is deliberately no control here. COMPETITIVE-SPEC 4.1 asks for overlap to be
 * surfaced and not resolved; a "merge" or "take theirs" button would be Tervin deciding
 * whose work survives, which is the user's decision and git's job.
 */
function Attribution({ mode, claim }: { mode: api.DiffMode; claim: api.PathAttribution | null }) {
  return (
    <div
      className="col"
      data-testid="review-attribution"
      style={{
        flex: "none",
        // The tightest rung on the scale: these two or three lines are one statement
        // about one file, and a gap that reads as separation would make them three.
        gap: "var(--sp-1)",
        // The panel inset, so the first word sits under the paths above it rather than
        // five pixels inside them.
        padding: "var(--sp-3) var(--sp-6)",
        // At the foot of the tree, so the rule is above it.
        borderTop: "1px solid var(--tervin-line)",
      }}
    >
      {claim ? (
        <>
          <div className="meta">
            {scopeWord(mode)}. Authored by {claim.author.runtime_name} in thread{" "}
            <span className="mono">{shortThread(claim.author.thread_id)}</span>.
          </div>
          {claim.also.length > 0 && (
            <div className="meta tone-amber">
              {claim.also.map((other) => (
                <span key={other.thread_id}>
                  Also changed by {other.runtime_name} in thread{" "}
                  <span className="mono">{shortThread(other.thread_id)}</span>.{" "}
                </span>
              ))}
              Tervin does not merge these.
            </div>
          )}
          <div className="meta">
            Attribution is file-level: the events name the file that changed, not the
            lines
            {claim.also.length > 0 ? ", so this is the same file and not necessarily the same region." : "."}
          </div>
        </>
      ) : (
        <div className="meta">
          No Thread reported changing this file. A change a Thread made inside a worktree
          of its own is attributed to that checkout and not to this one; an agent editing
          through a shell command leaves no record at all. Tervin does not guess an author
          from what was running.
        </div>
      )}
    </div>
  );
}

/**
 * What the scope on screen calls the state of the change.
 *
 * The mockup's word is "Uncommitted", which is true of the working-tree scope and of
 * neither of the other two on its own — a staged file is uncommitted *and* staged, and
 * saying only the first in the staged scope loses the distinction the scope exists for.
 */
function scopeWord(mode: api.DiffMode): string {
  switch (mode) {
    case "staged":
      return "Staged";
    case "unstaged":
      return "Unstaged";
    default:
      return "Uncommitted";
  }
}

/** The tail of a Thread id, as the inspector already prints it. */
function shortThread(id: string): string {
  return id.slice(-4);
}

function HunkView({
  path,
  hunk,
  index,
  mode,
  root,
  sideBySide,
  onApplied,
}: {
  path: string;
  hunk: api.Hunk;
  index: number;
  mode: api.DiffMode;
  /** The tree this hunk was read from; `null` is the project's. */
  root: string | null;
  sideBySide: boolean;
  onApplied: () => void;
}) {
  const s = useWorkspace();
  const [confirming, setConfirming] = useState(false);

  /**
   * Apply this hunk, in whichever of the three senses the mode makes available.
   *
   * `reverse` and `cached` are two independent facts and were coupled as `!reverse`,
   * which made only two of the four combinations reachable and got one of them wrong:
   *
   * | | `cached` | what it does |
   * |---|---|---|
   * | stage | true | put the hunk in the index |
   * | unstage | true, reversed | take it back out of the index |
   * | revert | false, reversed | discard it from the working tree |
   *
   * Unstaging was unreachable — `reverse` forced `cached` false, so the only reverse
   * action edited the working tree. On a `staged` diff that is the wrong tree entirely.
   */
  async function apply(action: "stage" | "unstage" | "revert") {
    try {
      // The tree the diff came from, never the default. Two checkouts of one repository
      // hold the same relative paths, so staging into the project tree a hunk read from a
      // Thread's worktree is a change git may well apply — to a file nobody was looking at.
      await api.gitApplyHunks(
        path,
        mode,
        [index],
        action !== "stage",
        action !== "revert",
        root ?? undefined,
      );
      onApplied();
    } catch (e) {
      s.pushNotice(describeError(e));
    } finally {
      setConfirming(false);
    }
  }

  return (
    <div style={{ borderBottom: "1px solid var(--tervin-line)" }}>
      <div
        className="row meta"
        style={{
          padding: "var(--sp-1) var(--sp-3)",
          background: "var(--tervin-bg)",
          gap: "var(--sp-2)",
        }}
      >
        <code className="mono tabular grow truncate">
          @@ −{hunk.old_start},{hunk.old_lines} +{hunk.new_start},{hunk.new_lines} @@
          {hunk.section ? ` ${hunk.section}` : ""}
        </code>
        {/* Staging is only meaningful where the hunk is not in the index yet.
            On a `staged` diff — index against HEAD — the hunk is already there, so
            `git apply --cached` was asked to add what was present and answered "patch
            does not apply", which is git's words for a control that should not have
            been offered. Reported exactly that way: `git ["apply", "--cached"] failed:
            error: patch failed: src/inventory.py:16`. What that hunk affords is coming
            back *out* of the index. */}
        {mode === "staged" ? (
          <button
            className="btn btn-ghost"
            onClick={() => void apply("unstage")}
            title="Take only this hunk back out of the index. The working tree keeps it."
          >
            Unstage hunk
          </button>
        ) : (
          <button
            className="btn btn-ghost"
            onClick={() => void apply("stage")}
            title="Stage only this hunk"
          >
            Stage hunk
          </button>
        )}
        {confirming ? (
          <>
            <span className="tone-amber">Discard these lines from the working tree?</span>
            <button className="btn btn-danger" onClick={() => void apply("revert")}>
              Revert
            </button>
            <button className="btn btn-ghost" onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </>
        ) : (
          <button
            className="btn btn-ghost tone-red"
            onClick={() => setConfirming(true)}
            title="Reverting edits the working tree; you will be asked to confirm"
          >
            Revert hunk
          </button>
        )}
      </div>

      {sideBySide ? <SideBySide hunk={hunk} /> : <Unified hunk={hunk} />}
    </div>
  );
}

/**
 * The unified gutter width and its right padding, in pixels.
 *
 * A line number is drawn at `--text-meta`'s 11.5px in whatever mono face the appearance
 * setting resolves — not at `--font-mono-size`, which is what the paragraph here used
 * to say and what made "four digits" a guess rather than a measurement. Re-measured in
 * `design/columns.test.ts` against IBM Plex Mono, the one mono face this repository
 * ships: five digits and the padding come to 40.5px, so a file of up to 99,999 lines
 * numbers cleanly and the sixth digit is where a number starts overflowing rather than
 * shifting the column.
 *
 * The face is the user's, so that is a bound taken on a representative rather than a
 * proof about the one on their machine. What makes it a reasonable bound is that a
 * monospaced face has a single advance, and the ones a terminal user picks sit near
 * 0.6em; the test says both halves of that out loud rather than implying the number
 * covers a face nobody here has.
 */
const GUTTER = 44;
const GUTTER_PADDING = 6;

/**
 * The sign column: `+`, `−`, `\` or a space, between the numbers and the code.
 *
 * A fixed column drawn in the same mono face as the gutters beside it. It used to be
 * 12px of whatever `--font-mono-size` resolves to, which is a terminal preference: a
 * `⌘=` in the terminal moves that between 9 and 32, so the code grew and the frame
 * around it did not, and at anything past about 19px the sign painted into the first
 * character of the line. The signs are furniture rather than code — the same reasoning
 * that puts the line numbers at `--text-meta` — so they are drawn at the meta rung with
 * the gutters and measured with them in `design/columns.test.ts`.
 *
 * 10 rather than 12: four glyphs at one advance is one advance plus room to sit off the
 * code, and the measurement is what sets it.
 */
const SIGN_COLUMN = 10;

/**
 * The one-character change marker at the head of a changed-file row.
 *
 * The same column the inspector's changed-file footer reserves, at the same width and
 * for the same reason — the paths beside it start on one edge, and a marker wider than
 * its column paints into the gap after it rather than truncating. Drawn in `.meta`, the
 * interface sans, so the terminal's font cannot move it; `design/columns.test.ts`
 * measures the widest of the eight `markerFor` can return against this number and holds
 * the two surfaces at one width, because the inspector's rows cross to this list.
 */
export const MARKER_COLUMN = 10;

/**
 * A path with its directory allowed to give way and its name not.
 *
 * The geometry and the argument are `.path-label` in the stylesheet. What is decided
 * here is where the cut falls: the last `/`, with the separator kept on the directory
 * so the two halves rejoin without one. A path with no separator is all name, which is
 * a file at the root of the project and is drawn exactly as it reads.
 *
 * No `title` of its own — the row that holds one of these carries the whole path in
 * its own, and a nested tooltip is a second answer to a question already answered.
 */
export function PathLabel({ path, className }: { path: string; className?: string }) {
  const cut = path.lastIndexOf("/");
  const dir = cut < 0 ? "" : path.slice(0, cut + 1);
  const name = cut < 0 ? path : path.slice(cut + 1);

  return (
    <span
      className={`path-label mono grow${className ? ` ${className}` : ""}`}
      style={{ fontSize: "var(--text-meta)" }}
    >
      {dir && <span className="path-dir truncate">{dir}</span>}
      <span className="path-name truncate">{name}</span>
    </span>
  );
}

function Unified({ hunk }: { hunk: api.Hunk }) {
  return (
    <div
      className="mono selectable"
      data-testid="diff-unified"
      // The hunk scrolls sideways, not each of its lines.
      //
      // Every line carried its own `overflowX: "auto"`, which is invisible on a machine
      // set to overlay scrollbars and ruinous on one set to *Show scroll bars: Always*:
      // macOS then draws a persistent horizontal scrollbar inside every line long enough
      // to overflow, so a diff of ordinary prose came back as a stack of grey bars with
      // the text behind them, and the space each bar reserves crushed the rows into one
      // another. Reported as "diffs and reviews are fucked up in the display", with a
      // screenshot of exactly that.
      //
      // One scroller here is also the right reading regardless: the lines of a hunk are
      // one document, and scrolling them independently means line 12 and line 13 can be
      // showing different columns of the same file.
      style={{ fontSize: "var(--font-mono-size)", overflowX: "auto" }}
    >
      {hunk.lines.map((line, i) => (
        <div
          key={i}
          className="row"
          // `max-content` so the row's tint reaches the end of the longest line rather
          // than stopping at the viewport edge, and `100%` so a short line's tint still
          // spans the full width. Without the pair, a scrolled hunk shows added lines
          // whose green stops in mid-air.
          style={{
            background: bgFor(line.kind),
            whiteSpace: "pre",
            gap: 0,
            width: "max-content",
            minWidth: "100%",
          }}
        >
          <span
            className="meta tabular"
            style={{ width: GUTTER, flex: "none", textAlign: "right", paddingRight: GUTTER_PADDING }}
          >
            {line.old_lineno ?? ""}
          </span>
          <span
            className="meta tabular"
            style={{ width: GUTTER, flex: "none", textAlign: "right", paddingRight: GUTTER_PADDING }}
          >
            {line.new_lineno ?? ""}
          </span>
          <span className="meta" style={{ width: SIGN_COLUMN, flex: "none" }}>
            {signFor(line.kind)}
          </span>
          <span>{line.content}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * The line-number column in side-by-side, which is the unified gutter again.
 *
 * It was `marginRight: 8` with no width, so a 999 and a 1000 started their code at
 * different offsets and every pane's first character wandered as the hunk went past a
 * power of ten. The two renderings are the same parsed data and the file's opening
 * paragraph says a link resolves identically in both, so the number sits in the same
 * column at the same width in both — `inline-block` because these are inline in a
 * `white-space: pre` cell rather than flex children.
 */
const SIDE_GUTTER = {
  display: "inline-block",
  width: GUTTER,
  textAlign: "right",
  paddingRight: GUTTER_PADDING,
} as const;

/**
 * Side-by-side, derived from the same hunk.
 *
 * Removed and added lines are paired positionally so a modified line sits
 * opposite its replacement rather than drifting down the page.
 */
function SideBySide({ hunk }: { hunk: api.Hunk }) {
  const rows: { left?: api.DiffLine; right?: api.DiffLine }[] = [];
  let i = 0;
  while (i < hunk.lines.length) {
    const line = hunk.lines[i]!;
    if (line.kind === "context") {
      rows.push({ left: line, right: line });
      i++;
      continue;
    }
    const removals: api.DiffLine[] = [];
    const additions: api.DiffLine[] = [];
    while (i < hunk.lines.length && hunk.lines[i]!.kind === "removed") removals.push(hunk.lines[i++]!);
    while (i < hunk.lines.length && hunk.lines[i]!.kind === "added") additions.push(hunk.lines[i++]!);
    if (removals.length === 0 && additions.length === 0) i++;
    const pairs = Math.max(removals.length, additions.length);
    for (let p = 0; p < pairs; p++) {
      rows.push({ left: removals[p], right: additions[p] });
    }
  }

  return (
    <div
      className="mono selectable"
      data-testid="diff-side-by-side"
      // Two columns, each its own horizontal scroller, and that shape is the third
      // attempt at this control.
      //
      // It was `overflowX: "auto"` on every *cell*, which on a machine set to *Show
      // scroll bars: Always* drew a macOS scrollbar inside every line long enough to
      // overflow — the reported "diffs and reviews are fucked up in the display".
      // Replacing it with one scroller around a `width: max-content` grid fixed the bars
      // and broke the layout instead: two `1fr` tracks under a max-content constraint
      // take the widest line *each*, so the grid came out about twice the pane and the
      // right half was pushed off the edge with only its line numbers showing.
      //
      // A flex row of two `1 1 0` columns is what does both. Each half is exactly half
      // the pane whatever its longest line is, and each scrolls its own overflow — one
      // scrollbar per side rather than one per line. Left and right rows stay opposite
      // one another without a grid to hold them, because `white-space: pre` makes every
      // row exactly one line tall and both columns are built from the same `rows`.
      style={{ fontSize: "var(--font-mono-size)", display: "flex", alignItems: "stretch" }}
    >
      <div
        data-testid="diff-left"
        style={{
          // `minWidth: 0` or the column refuses to shrink below its content and the
          // flex basis does nothing — the default `min-width: auto` on a flex item is
          // exactly the trap that made the previous attempt overflow.
          flex: "1 1 0",
          minWidth: 0,
          overflowX: "auto",
          borderRight: "1px solid var(--tervin-line)",
        }}
      >
        {rows.map((row, i) => (
          <div
            key={i}
            style={{
              background: row.left ? bgFor(row.left.kind) : "transparent",
              whiteSpace: "pre",
              padding: "0 var(--sp-1)",
              // The tint reaches the end of the longest line rather than stopping at the
              // viewport edge, and a short line's tint still spans the full width.
              width: "max-content",
              minWidth: "100%",
            }}
          >
            <span className="meta tabular" style={SIDE_GUTTER}>
              {row.left?.old_lineno ?? ""}
            </span>
            {row.left?.content ?? ""}
          </div>
        ))}
      </div>
      <div
        data-testid="diff-right"
        style={{ flex: "1 1 0", minWidth: 0, overflowX: "auto" }}
      >
        {rows.map((row, i) => (
          <div
            key={i}
            style={{
              background: row.right ? bgFor(row.right.kind) : "transparent",
              whiteSpace: "pre",
              padding: "0 var(--sp-1)",
              width: "max-content",
              minWidth: "100%",
            }}
          >
            <span className="meta tabular" style={SIDE_GUTTER}>
              {row.right?.new_lineno ?? ""}
            </span>
            {row.right?.content ?? ""}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Diff backgrounds are tinted, not saturated: the text has to stay readable. */
function bgFor(kind: api.DiffLineKind): string {
  switch (kind) {
    case "added":
      return "color-mix(in srgb, var(--tervin-green) 14%, transparent)";
    case "removed":
      return "color-mix(in srgb, var(--tervin-red) 14%, transparent)";
    default:
      return "transparent";
  }
}

function signFor(kind: api.DiffLineKind): string {
  return kind === "added" ? "+" : kind === "removed" ? "−" : kind === "no_newline" ? "\\" : " ";
}

/**
 * One letter for what happened to a file, in the vocabulary the whole product uses.
 *
 * Exported because `GitPanel` draws the same eight kinds two columns away and derived
 * its letter by uppercasing the first character of the kind, which collapsed
 * `untracked` and `unmerged` onto one `U` — a file nobody has added and a file with
 * conflict markers in it, reported by the same mark on the same surface.
 *
 * `?` and `!` are git's own for the first of those and not for the second: porcelain
 * writes `??` for untracked and `UU` for unmerged. `U` is not available here because it
 * is the letter this list already has to keep apart, so the unmerged case takes the
 * mark that reads as "stop", and the row's `title` carries the word.
 */
export function markerFor(kind: api.ChangeKind): string {
  const map: Record<string, string> = {
    added: "A",
    modified: "M",
    deleted: "D",
    renamed: "R",
    copied: "C",
    type_changed: "T",
    untracked: "?",
    unmerged: "!",
  };
  return map[kind] ?? "M";
}
