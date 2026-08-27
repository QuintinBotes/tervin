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
 * **Which copy of the repository is a question this surface has to ask.** An agent gets
 * a checkout of its own by default, so the files it edits are not the project's, and
 * Review read only the project's. The result was the surface whose whole job is showing
 * what an agent changed drawing an empty list under a sentence promising that agent
 * edits would appear in it, with nothing on screen saying the edits were in another
 * checkout. So the copy is chosen here and travels with every call — the diff, the
 * attribution, and the hunk that gets staged, because a hunk applied to the checkout the
 * diff did *not* come from is the one failure git would happily accept.
 *
 * What can be chosen is what Rust will read: a worktree this process still holds for a
 * Thread. One kept from an earlier run is on disk and in no registry, so it is named as
 * a leftover rather than offered — the confinement is the registry and not the shape of
 * the path, and this surface does not get to argue with it. In everything the reader
 * sees, that is *its own copy of the repo*: "worktree" is git's word for the mechanism
 * and stays in the code, in the API names and in the one command the leftovers line
 * tells you to type.
 *
 * ## The shape the redesign gives it
 *
 * Two regions. On the left, in a `--review-tree-w` column, the surface header — the
 * count of changed files, and the one line saying which checkout they are in — then the
 * scope chips, then the changed-file list, with the attribution at its foot. On the
 * right, a panel holding one file: a header carrying the path, who changed it and the
 * *Mark reviewed* toggle, and under it the diff.
 *
 * Below `NARROW` the surface has one column for everything, and there the header and the
 * chips sit above the list, which docks at `--review-dock-h` over the diff. Both numbers
 * and the argument for which axis each is spent on are at the tokens.
 *
 * **The reference's rail is the header and the file rows and nothing else, and this
 * one cannot be**: a scope has to be chosen somewhere, a diff has to be drawn one way
 * or the other, and the repository has to be re-read. All three stay in the rail rather
 * than moving to the panel's header, because that header is drawn only while a file is
 * open — the argument is at the controls themselves.
 *
 * ## Three departures from the reference build, all deliberate
 *
 * The reference draws the diff on `--paper`, its terminal-well material. Here the panel
 * is `--tervin-panel`, the chrome's own raised surface, because this product's well is
 * near-black under *both* chromes — `design/well.test.ts` holds that, and it is what lets
 * the six well-interior colours be one pinned set — so a diff drawn on the well would be
 * a near-black slab in the middle of the light chrome. What the reference is asking for is
 * a slab that reads as separate from the page, and `--tervin-panel` is this product's
 * name for that.
 *
 * The reference marks a reviewed file with a green seam and nothing else. A state told
 * by colour alone is what the design system refuses, so the seam is here *and* the word
 * `reviewed` is on the row beside it. The row's own 2px left border is not available for
 * the seam: that border already means "selected" in every list in the product, and it is
 * on spec 20.8's enumerated list of the six places the accent may appear.
 *
 * The reference's diff body is one uninterrupted listing — header, then code, with no
 * `@@` row and nothing between one hunk and the next. Tervin's has a row there because
 * that row is where a hunk is staged and reverted, and a control that is not drawn is a
 * capability that is not there. What that costs against the reference is a horizontal
 * band every few lines, so the band is drawn as quietly as a boundary can be drawn: no
 * fill, a hairline where the boundary actually is, and nothing above the first hunk.
 */

import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { FilterChip, SurfaceHeader } from "./Surface";

/**
 * How many leftover checkouts are listed by path before the rest become a count.
 *
 * Six is two more than anyone has open Threads at once, so the ordinary case lists
 * every one of them; past that the list stops being read and the number is the
 * information. Nothing is unreachable beyond it — `git worktree list` in the project
 * prints the whole set, and the line below says so.
 */
const LISTED_LEFTOVERS = 6;

/**
 * The three scopes a diff can be read at, and the chips that choose one.
 *
 * A `<select>` before the redesign, and the change is not only a shape: three options is
 * what a row of chips is for, and a closed list of three is exactly what a picker hides.
 * Every chip is drawn whether or not it would match anything, which is `FilterChip`'s own
 * rule — an empty result is a fact about the diff, and a control that disappeared when it
 * had nothing to show would make the row change shape as the repository does.
 *
 * The labels are one word because the column is 236px wide and three chips have to sit on
 * one line of it. What a word cannot hold goes in `why`, which the chip carries as its
 * tooltip: "All" is not self-explaining, and `docs/INDICATION.md` §5 records that a
 * tooltip may never open in the shipped webview — so the scope is also said in full in
 * the attribution sentence at the foot of the list, which is where it is load-bearing.
 */
const SCOPES: readonly { mode: api.DiffMode; label: string; why: string }[] = [
  {
    mode: "working_tree",
    label: "All",
    why: "Everything uncommitted: what the index holds and what it does not, together.",
  },
  { mode: "unstaged", label: "Unstaged", why: "Only what the index does not hold yet." },
  { mode: "staged", label: "Staged", why: "Only what the index holds, against HEAD." },
];

/**
 * The height of the diff panel's header, in pixels.
 *
 * 42 is the reference build's, and it is a rung this stylesheet does not have: the shell
 * rungs run 30, 31 and 32 and the bar above the surface is 52. It is written here rather
 * than added to the scale because it is one header on one surface — a rung is a decision
 * about every control at that size, and there is exactly one thing this tall.
 *
 * What it has to hold is a 26px control with room around it, which is what makes it a
 * measurement rather than a copy: 42 leaves 8 above and below `.btn`'s `--h-26`, the same
 * air `.panel-header` gives its own row.
 */
const DIFF_HEADER_HEIGHT = 42;

/**
 * The leading of one diff line.
 *
 * 1.6 is the reference build's and it is looser than the app's own 1.45. A diff is read
 * across rather than down — the eye lands on one line and follows it to the end — and the
 * tinted row backgrounds need the space between them to read as separate rows rather than
 * as one block of colour. It is the same number `.empty` takes, for a related reason.
 */
const DIFF_LINE_HEIGHT = 1.6;

export function ReviewPanel({ narrow = false }: { narrow?: boolean }) {
  const s = useWorkspace();
  const [mode, setMode] = useState<api.DiffMode>("working_tree");
  /**
   * The checkout being reviewed: an agent's own copy of the repo, or `null` for the
   * project directory.
   *
   * Local, like the scope beside it, and for the same reason: it is about one visit to
   * this surface. It is also not a preference to remember — a copy is gone once its
   * Thread ends clean, and restoring a selection that names a directory that no longer
   * exists would open Review on an error.
   */
  const [root, setRoot] = useState<string | null>(null);
  /**
   * Thread checkouts still on disk. `null` is "not read", which is not "there are none":
   * a failed call must not draw the sentence that says nothing accumulated.
   */
  const [worktrees, setWorktrees] = useState<api.KeptWorktree[] | null>(null);
  /**
   * Which files this visit has been read through, by path.
   *
   * Held here and nowhere else, which is a limit rather than a choice of storage: there is
   * no field for it in the store and none in the settings database, so a mark made here is
   * gone the moment Review is left. The control says exactly that in its tooltip rather
   * than implying a record it does not write — a "Mark reviewed" that silently forgets is
   * a capability claimed and not held, which is the one thing this product may not do.
   *
   * Cleared when the checkout changes: two copies of one repository hold the same relative
   * paths, and a mark made against one of them is not a claim about the other's file.
   */
  const [reviewed, setReviewed] = useState<Record<string, boolean>>({});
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
  // render as it: a failed call that drew "no agent reported changing this file" under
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
      // The same checkout the diff came from. A claim recorded inside one copy of the
      // repository is not a claim about another copy of the same file.
      setAttribution(await api.reviewAttribution(root ?? undefined));
    } catch (e) {
      setAttribution(null);
      s.pushNotice(describeError(e));
    }

    // Third call, third failure: which checkouts exist is what the scope picker offers
    // and what the leftovers line reports, and neither is a reason to withhold a diff.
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

  // A checkout stops being readable the moment its Thread ends: the registry is what the
  // git commands accept, and a Thread that ended clean took the copy with it. Said and
  // stepped back rather than left pointing at a directory every call now refuses, which
  // would read as Review breaking rather than as the agent having finished.
  useEffect(() => {
    if (!root || worktrees === null || chosen) return;
    setRoot(null);
    s.pushNotice(
      "That agent's own copy of the repo is no longer open. Review is showing the project directory.",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, worktrees, chosen]);

  /**
   * The header and the controls, drawn once and placed by the layout.
   *
   * In the column arrangement they are the top of the 236px rail, which is where the
   * reference build puts them and where they line up with the file rows underneath. In
   * the docked arrangement the list is 172px tall and cannot hold them, so they sit above
   * it — the same pieces in the only other place there is room for them.
   */
  const head = (
    <div
      className="col"
      style={{
        flex: "none",
        gap: "var(--sp-4)",
        // The panel inset, less the 2px a `.list-row` reserves outside its padding box
        // for the selection border. The subtraction *is* the alignment: without it the
        // title starts two pixels to the left of every file name under it, which is the
        // arithmetic `FileExplorer` writes at its own rows for the same reason.
        padding: "0 var(--sp-6) var(--sp-5) calc(var(--sp-6) + 2px)",
      }}
    >
      <SurfaceHeader
        kicker="review"
        title={changedFilesTitle(diffs.length)}
        line={surfaceLine(chosen)}
      />

      {/* Wrapping on purpose. Three one-word chips fit across 236px and the picker below
          them does not always exist, so the row is short in the ordinary case — but the
          rail is a token and a chrome with wider metrics is not this component's to
          refuse. A second line of chips is a row that got longer; a clipped chip is a
          filter that cannot be reached. */}
      <div className="row" style={{ flexWrap: "wrap", gap: "var(--sp-2)" }}>
        {SCOPES.map((scope) => (
          <FilterChip
            key={scope.mode}
            label={scope.label}
            why={scope.why}
            selected={mode === scope.mode}
            onSelect={() => setMode(scope.mode)}
          />
        ))}
      </div>

      {/*
        Both of these stay in the rail, and the reference build has neither — its rail is
        the surface header and the file rows and nothing else. They stay because of what
        happens to them in the only other place there is room for them: the diff panel
        draws its 42px header *only while a file is open*, so a control moved up there is
        a control that is gone at exactly the moment an empty Review is the thing a
        reader has to get out of. That is the same argument `DiffPanel` makes for keeping
        its empty states inside the panel rather than instead of it.

        The rendering toggle was moved there and moved back, and what settled it is that
        the move bought nothing: Refresh has to be on this row whatever happens to the
        toggle, so the rail is exactly as tall either way and the only difference was a
        control that vanished on an empty surface.
      */}
      <div className="row" style={{ gap: "var(--sp-2)" }}>
        {/*
          Labelled with the rendering it switches to, not the one already on screen.
          A button that names the current state reads as a state, and the diff below it
          is already showing which one that is.
        */}
        <button className="btn btn-ghost" onClick={() => s.setDiffSideBySide(!side)}>
          {side ? "Unified" : "Side by side"}
        </button>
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

      {/* Only when there is a second checkout to choose. A picker with one option is a
          control that says nothing, and the empty state below says what the project
          directory is showing anyway. */}
      {readable.length > 0 && (
        <select
          value={root ?? ""}
          onChange={(e) => {
            setRoot(e.target.value || null);
            // The file open in one checkout is not the file to open in another, and
            // carrying the selection across produced a diff request for a path that
            // was not in the new list. The reviewed marks go with it, for the reason
            // at the state: the same relative path in another copy is another file.
            s.setReviewFile(null);
            setReviewed({});
          }}
          aria-label="Which copy of the repo"
          // `review-tree` is this picker and not the changed-file column, which is
          // `review-files` and wears `.review-tree`. Two names one letter apart, kept
          // because both are what their thing is called: a checkout is a *tree* to git,
          // and the tree in the layout is a list of files.
          data-testid="review-tree"
          title="Which checkout to review: your project directory, or the copy an agent is editing"
        >
          <option value="">Your project directory</option>
          {readable.map((w) => (
            <option key={w.path} value={w.path} title={w.path}>
              {w.branch}
              {w.uncommitted !== null && ` · ${w.uncommitted} changed`}
            </option>
          ))}
        </select>
      )}
    </div>
  );

  /**
   * The changed-file list, and the claim about who changed the one that is open.
   *
   * One markup in both placements. The list used to be built twice — once for the column
   * and once for the dock — which is two lists that agree until somebody edits one.
   */
  const list = (
    <>
      <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
        {diffs.map((d) => (
          <FileRow
            key={d.path}
            diff={d}
            selected={d.path === selected}
            reviewed={reviewed[d.path] === true}
            onSelect={() => s.setReviewFile(d.path)}
          />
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
    </>
  );

  const body = (
    <DiffPanel
      active={active}
      diffs={diffs}
      chosen={chosen}
      readable={readable}
      mode={mode}
      root={root}
      side={side}
      changedBy={active ? changedBy(attribution, active.path) : null}
      reviewed={active ? reviewed[active.path] === true : false}
      onToggleReviewed={() =>
        active &&
        setReviewed((was) => ({ ...was, [active.path]: !(was[active.path] === true) }))
      }
      onApplied={() => void load()}
    />
  );

  return (
    // `width: 100%` and `minWidth: 0` are load-bearing: this renders as a flex item,
    // and a flex item with no width sizes to its content — which left the right-hand
    // half of the surface empty.
    <div className="col" style={{ height: "100%", minHeight: 0, width: "100%", minWidth: 0 }}>
      {/* Checkouts Tervin cut and cannot read, said where the copies are chosen.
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

      {narrow ? (
        <div className="col grow" style={{ minHeight: 0, gap: "var(--sp-5)" }}>
          {head}
          <div className="review-dock" data-testid="review-files">
            {list}
          </div>
          {body}
        </div>
      ) : (
        // `.row-stretch` rather than `.row`, because a column of files and a column of
        // hunks both want the whole height rather than to be centred in it.
        <div className="row-stretch grow" style={{ minHeight: 0, gap: "var(--sp-6)" }}>
          <div className="review-tree" data-testid="review-files">
            {head}
            {list}
          </div>
          {body}
        </div>
      )}
    </div>
  );
}

/**
 * The count, as the surface title says it.
 *
 * A count and not a mood: zero changed files is `0 changed files`, and the empty state
 * inside the panel is where the sentence about what that means lives. A title that read
 * "Nothing to review" would be saying the same thing twice and would be the half a reader
 * cannot act on.
 */
function changedFilesTitle(count: number): string {
  return `${count} changed file${count === 1 ? "" : "s"}`;
}

/**
 * The one line under the title: which checkout these files are in.
 *
 * The reference build's sentence — "All inside the agent's own copy of the repo." — is
 * true of exactly one of the two cases this surface has, and drawn over the project
 * directory it would be the honesty rule failing in the direction that costs most: the
 * reader has no way to tell. So the sentence is chosen by what is actually being read.
 */
function surfaceLine(chosen: api.KeptWorktree | null): string {
  return chosen
    ? "All inside the agent's own copy of the repo."
    : "All in your project directory, not in a copy of the repo an agent is editing.";
}

/**
 * Who changed the file in the panel header, in the four words a header can hold.
 *
 * Three answers, and the third is the one that matters: `null` means the attribution
 * call has not answered, and a header that said "no agent reported changing it" then
 * would be reporting a finding nobody made. The full statement — what attribution covers
 * and what it does not — is at the foot of the list; this is the glance.
 */
function changedBy(attribution: api.PathAttribution[] | null, path: string): string | null {
  if (attribution === null) return null;
  const claim = attribution.find((a) => a.path === path);
  return claim ? `changed by ${claim.author.runtime_name}` : "no agent reported changing it";
}

/**
 * One changed file, as two lines in a 236px column.
 *
 * The name is on the first line in the code's own face with the counts beside it, and the
 * directory is under it in the quiet ink — which is the split the reference build draws
 * and the reason it is worth the second line: a 236px column cannot hold
 * `crates/tervin-pty/src/reflow.rs`, and the half a reader is looking for is the half at
 * the end.
 *
 * `.list-row` and not a row of this component's own. It carries the padding, the hairline,
 * the hover and the 2px accent border that marks a selected row in every list in the
 * product — and that border is why the reviewed seam is a second bar rather than that one:
 * two meanings on one mark is a mark that says neither.
 *
 * The counts are `--muted` and not green and red. That is the redesign's colour rationing
 * rather than a loss: `+5` and `−1` are already two words that cannot be confused, the
 * signs carry it, and a green and a red on every row of a list spends the two colours this
 * product reserves for "this needs you" and "gated or passed" on arithmetic.
 */
function FileRow({
  diff,
  selected,
  reviewed,
  onSelect,
}: {
  diff: api.FileDiff;
  selected: boolean;
  reviewed: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      className="list-row"
      aria-selected={selected}
      onClick={onSelect}
      title={diff.path}
      style={{
        // `.list-row`'s own 12 is the gap between a control and its label; this row is
        // three fields of one string and reads as one thing.
        gap: "var(--sp-2)",
        // The two lines are a block, and a block beside a seam is aligned to its top
        // rather than centred on it — `.list-row` centres, which would float a two-line
        // row's seam in the middle of it.
        alignItems: "stretch",
      }}
    >
      {/*
        The seam: the redesign's mark for a file that has been read through. 2px at
        radius 2, which is the geometry `.run-seam` sets for every seam in the product —
        half the bar's width rounds its ends rather than putting a corner on a box.

        Hairline when the file is unread, green when it has been read through, which is
        what makes this a bar that *turns* rather than one that appears. It was drawn
        transparent, on the reasoning that a hairline this close to the row's own
        selection border would read as one thick rule — and that is not the geometry
        this row has: `.list-row` puts thirteen pixels of padding between its 2px left
        border and the first thing inside it, so the two are a word apart rather than
        touching. What the transparent version cost is the rail's vertical rhythm, which
        in the reference is four faint bars down the left of the list and is most of why
        it reads as a list of files rather than as four paragraphs.
      */}
      <span
        aria-hidden="true"
        style={{
          width: 2,
          flex: "none",
          borderRadius: 2,
          background: reviewed ? "var(--tervin-green)" : "var(--tervin-hairline)",
        }}
      />
      <span className="col grow" style={{ gap: "var(--sp-0)" }}>
        <span className="row" style={{ gap: "var(--sp-3)" }}>
          {/* One letter for what happened to the file. The counts below cannot say it —
              a deleted file and a file whose every line changed both read `−N` — and
              `unmerged` is the one this column exists for: a file with conflict markers
              in it and a file nobody has added were reported by the same mark until
              `markerFor` became the one table all three surfaces read. */}
          <span
            className="meta tabular"
            style={{ width: MARKER_COLUMN, flex: "none" }}
            title={diff.kind}
          >
            {markerFor(diff.kind)}
          </span>
          <span className="mono truncate grow" style={{ fontSize: "var(--text-control)" }}>
            {basename(diff.path)}
          </span>
          {diff.binary ? (
            <span className="meta" style={{ flex: "none" }}>
              binary
            </span>
          ) : (
            <span className="meta mono tabular" style={{ flex: "none" }}>
              +{diff.added_lines} −{diff.removed_lines}
            </span>
          )}
        </span>
        <span className="row" style={{ gap: "var(--sp-3)" }}>
          <span
            className="mono truncate grow"
            data-testid="review-file-dir"
            style={{ fontSize: "var(--text-meta)", color: "var(--tervin-dim)" }}
          >
            {directory(diff.path)}
          </span>
          {/* The word, because the seam is a colour and a colour is not a state. Kept on
              the second line so the first stays the file's own three fields — and green,
              which reinforces the seam rather than replacing what it says. */}
          {reviewed && (
            <span className="meta tone-green" style={{ flex: "none" }}>
              reviewed
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

/** The file's own name: everything after the last separator, or the whole of it. */
function basename(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? path : path.slice(cut + 1);
}

/**
 * The directory the file is in, with its trailing separator kept.
 *
 * The separator stays on the directory so the two halves rejoin into the path without
 * one being added back, which is `PathLabel`'s rule one line down and the same reason:
 * a path split for layout has to be a split and not a rewrite. Empty for a file at the
 * root of the project, which draws as a name with nothing under it.
 */
function directory(path: string): string {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? "" : path.slice(0, cut + 1);
}

/**
 * The panel that holds one file: its header, and its diff.
 *
 * The empty states are inside it rather than instead of it, which is the change the
 * redesign's layout forces and is right anyway: the list, the scope chips and Refresh are
 * on the left and are what a reader with nothing on screen needs to reach. A surface that
 * replaced everything with a paragraph took the controls away at the moment they were the
 * only useful thing on it.
 */
function DiffPanel({
  active,
  diffs,
  chosen,
  readable,
  mode,
  root,
  side,
  changedBy,
  reviewed,
  onToggleReviewed,
  onApplied,
}: {
  active: api.FileDiff | undefined;
  diffs: api.FileDiff[];
  chosen: api.KeptWorktree | null;
  readable: api.KeptWorktree[];
  mode: api.DiffMode;
  root: string | null;
  side: boolean;
  changedBy: string | null;
  reviewed: boolean;
  onToggleReviewed: () => void;
  onApplied: () => void;
}) {
  return (
    <div
      className="col"
      style={{
        flex: "1 1 0",
        minWidth: 0,
        minHeight: 0,
        // `--radius-well` at 10 rather than `--radius-panel` at 8, and it is the
        // redesign's own radius sentence deciding it: "8px controls, 9–12px containers,
        // 12–14px overlays". This is the container — a slab most of the surface wide
        // and the whole of it tall — and it is drawn at the same rung, out of the same
        // token, as `[data-pane]`. The two are the only things in the product that
        // shape. `token-values.test.ts` keeps 8 and 10 as separate names for the reason
        // that matters here: overlays move to 12–14 later and neither of these travels
        // with them.
        borderRadius: "var(--radius-well)",
        border: "1px solid var(--tervin-line)",
        background: "var(--tervin-panel)",
        // The header's rule and the first tinted diff row both have to stop at the
        // corner rather than paint past it.
        overflow: "hidden",
      }}
    >
      {active && (
        <div
          className="row"
          style={{
            flex: "none",
            height: DIFF_HEADER_HEIGHT,
            gap: "var(--sp-4)",
            padding: "0 var(--sp-7)",
            borderBottom: "1px solid var(--tervin-hairline)",
          }}
        >
          {/*
            The path and the claim about it are one phrase, and the header's free space
            goes after them rather than between them. `margin-right: auto` is what puts
            it there, and the wrapper is what makes that expressible: `PathLabel` wears
            `.grow`, so flat in this row the path absorbed everything the buttons did not
            and drove "changed by Claude Code" across to sit against them — two facts
            about one file at opposite ends of a 42px bar, which is not what the
            reference draws and is not how either reads.
          */}
          <span
            className="row"
            style={{
              flex: "0 1 auto",
              minWidth: 0,
              marginRight: "auto",
              gap: "var(--sp-4)",
            }}
          >
            <PathLabel path={active.path} size="control" />
            {/* Absent rather than blank when the attribution call has not answered: an
                empty slot where a name goes reads as "nobody", and nobody is a finding. */}
            {changedBy && (
              <span className="meta truncate" style={{ flex: "0 1 auto" }}>
                {changedBy}
              </span>
            )}
          </span>
          <button
            className="btn"
            aria-pressed={reviewed}
            onClick={onToggleReviewed}
            // What the press writes, and what it does not. There is no field for this in
            // the store and no row for it in the settings database, so the mark lives as
            // long as this visit does — said here rather than left to be discovered,
            // which is the honesty rule at the scale of one control.
            title="Marks this file read through. Tervin does not record it: leaving Review forgets the mark."
            style={
              reviewed
                ? { borderColor: "var(--tervin-green)", color: "var(--tervin-green)" }
                : undefined
            }
          >
            {reviewed ? (
              <>
                Reviewed{" "}
                {/* Alone in its span, which is how `design/glyphs.test.ts` records this
                    character: the bundled faces do not carry it, so it falls back to a
                    system face and a fallback inside a word would set two typefaces in
                    one label. */}
                <span aria-hidden="true">✓</span>
              </>
            ) : (
              "Mark reviewed"
            )}
          </button>
        </div>
      )}

      <div
        className="grow"
        style={{
          overflow: "auto",
          minHeight: 0,
          // The reference build insets its diff by 7px top and bottom and by nothing on
          // the sides, and both halves of that are deliberate: a tinted row has to reach
          // the panel's edges — a tint that stopped short would draw a second, softer
          // border inside the real one — while the first line of code sitting against
          // the header's rule reads as the header having a row of code stuck to it.
          //
          // `--sp-2` at 6 rather than a literal 7. The rung is the smallest gap on the
          // scale that is still a gap, which is what this is; a pixel that exists only
          // because the reference happened to be built on a different scale is a number
          // nobody after this can argue with.
          padding: "var(--sp-2) 0",
        }}
      >
        {diffs.length === 0 ? (
          <div className="empty" data-testid="review-empty">
            {emptyStateFor(chosen, readable)}
          </div>
        ) : !active ? (
          <div className="empty">Select a file to see its diff.</div>
        ) : active.binary ? (
          <div className="empty">
            {/* "shows that it changed, not how" rather than the sentence about what
                rendering it would produce: the reader is looking at the absence of a
                diff, and what they need is what the absence means. */}
            {active.path} is a binary file. Tervin shows that it changed, not how.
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
              onApplied={onApplied}
            />
          ))
        )}
      </div>
    </div>
  );
}

/**
 * What an empty list means, which depends on which checkout produced it.
 *
 * The sentence this replaced said agent edits would appear here, and after Threads
 * were given checkouts of their own that was false in the default arrangement: the
 * agents were editing a copy Review never read, and the surface said nothing about
 * it. Copy that promises a capability the code no longer has is the honesty rule failing
 * in the direction that costs the most, because the reader has no way to tell.
 */
function emptyStateFor(chosen: api.KeptWorktree | null, readable: api.KeptWorktree[]): string {
  if (chosen) {
    // The caveat stays and the introduction goes: the header a few pixels up already says
    // this is the agent's own copy, and what a reader cannot see is that the branch may
    // hold committed work this list is silent about.
    return (
      `No uncommitted changes in ${chosen.branch}. Work that agent has committed to the ` +
      `branch is not shown here.`
    );
  }

  const changed = readable.filter((w) => (w.uncommitted ?? 0) > 0).length;
  if (changed > 0) {
    return (
      `No uncommitted changes in your project directory. ${changed} agent` +
      `${changed === 1 ? " has changes in its own copy of the repo" : "s have changes in copies of the repo of their own"} — choose ` +
      `one above to review them. Tervin never commits on your behalf.`
    );
  }
  return (
    "No uncommitted changes in your project directory. An agent edits its own copy of the " +
    "repo unless it was started with the project directory shared, so its changes appear " +
    "here only when that copy is chosen above. Tervin never commits on your behalf."
  );
}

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
      {/* Two facts and the way out. What used to sit between them — "so nothing below
          describes that directory" — is what *outside it* already says, and a reader who
          has this line at all is a reader who noticed the two halves disagreeing. */}
      Showing <span className="mono">{root}</span>, the open project. The focused pane is
      at <span className="mono">{paneCwd}</span>, outside it — open that as a project to
      review it here.
    </div>
  );
}

/**
 * Checkouts on disk that this Review cannot open.
 *
 * They exist because Tervin never passes `--force`: an agent that ended with uncommitted
 * work keeps its whole copy of the repository, and that copy outlives the process that
 * made it. The git commands accept a directory the running process still holds for a
 * Thread, so one from an earlier session is readable by git and not by Tervin — and the
 * honest thing is to name it and the command that removes it, not to offer a control that
 * would be refused. The command is git's own and keeps git's own word for the mechanism;
 * it is the one place on this surface where a reader is being told what to type.
 */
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
      {/* The refusal and the route, which are the two halves that have to be here. Why
          they exist at all — Tervin never passes `--force`, so an agent that ended with
          uncommitted work keeps its whole copy — is the docblock above rather than a
          third sentence in a band nobody wants to read twice. */}
      <div className="meta">
        {worktrees.length} cop{worktrees.length === 1 ? "y" : "ies"} of the repo from an
        earlier session {worktrees.length === 1 ? "is" : "are"} still on disk, and Tervin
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
 * now the common one is named first: an agent working in a copy of the repo of its own
 * recorded a path in *that* checkout, and the project directory's copy of the same file is
 * a different file it never touched — which is what
 * `a_change_inside_a_threads_own_worktree_is_not_a_change_to_the_project_tree` pins down.
 * The other is a file changed through a shell command, or by a Tier 3 pane Tervin can
 * only watch, which produces no attribution event at all. Naming a single cause left the
 * reader concluding the agent had bypassed its edit tool and that Tervin's event stream
 * was incomplete, when the events exist and were declined for this checkout. Naming
 * whichever Thread was running would be a guess printed as a record, so the absence is
 * stated instead.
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
        // At the foot of the list, so the rule is above it.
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
          {/* Both causes in one clause rather than one sentence each. Which of the two it
              was is not a thing this surface can tell, and the reason the pair is named at
              all is that either one makes an absence look like a finding. */}
          No agent reported changing this file. A change made inside an agent&rsquo;s own
          copy of the repo, or through a shell command, leaves no record here — Tervin
          does not guess an author.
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
 *
 * This is also where the scope chips' one-word labels are said in full. "All" is the chip
 * because three chips have to fit across 236px; "Uncommitted" is the word, and it is on
 * screen under the file it describes.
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
  /** The checkout this hunk was read from; `null` is the project directory's. */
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
      // The checkout the diff came from, never the default. Two copies of one repository
      // hold the same relative paths, so staging into the project directory a hunk read
      // from an agent's own copy is a change git may well apply — to a file nobody was
      // looking at.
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
    <div>
      <div
        className="row meta"
        style={{
          padding: "var(--sp-1) var(--sp-7)",
          gap: "var(--sp-2)",
          // A hairline above the second hunk and every one after it, where the boundary
          // is, instead of a filled band above all of them and a rule under the last.
          //
          // The reference build's diff body is one continuous listing: no `@@` row, no
          // fill, nothing at all between the header and the code. Tervin's cannot be
          // that, because this row is where a hunk is staged and reverted and a control
          // that is not drawn is a capability that is not there. What it can be is
          // quiet — so the recessed `--tervin-bg` fill is gone, and a boundary is drawn
          // once, in the place the boundary is.
          //
          // The old shape put the rule on the wrapper, below every hunk including the
          // last, which drew a closing edge across a panel that had not closed — and it
          // did it a `--sp-2` above the panel's own bottom corner now that the body is
          // inset.
          borderTop: index > 0 ? "1px solid var(--tervin-hairline)" : undefined,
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
            {/* The rollback path, said because there is not one. Discarded working-tree
                lines that were never staged are in no git object, so nothing in git and
                nothing in Tervin brings them back — and a confirmation that asks the
                question without saying that is asking about a reversible edit. DESIGN.md's
                Copy table gives the wording for exactly this case. Kept to one line at the
                meta rung so the confirming row does not gain a second. */}
            <span className="tone-amber">
              Discard these lines from the working tree? Tervin cannot bring them back.
            </span>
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
 * 50 and 11 are the redesign's numbers and they are wider than the 44 and 6 they replace,
 * which had been measured to the character: five digits and the padding came to 40.5px in
 * IBM Plex Mono at the meta rung, and 44 was that plus a little. The new pair holds the
 * same five digits with 4.5px more air between the number and the sign, and the air is
 * the point — at 6px the number and the sign read as one column of noise before the code.
 *
 * A line number is drawn at `--text-meta`'s 11.5px in whatever mono face the appearance
 * setting resolves — not at `--font-mono-size`, which a `⌘=` in the terminal moves between
 * 9 and 32. `design/columns.test.ts` re-measures both against Plex Mono, the one mono face
 * this repository ships.
 *
 * The face is the user's, so that is a bound taken on a representative rather than a
 * proof about the one on their machine. What makes it a reasonable bound is that a
 * monospaced face has a single advance, and the ones a terminal user picks sit near
 * 0.6em; the test says both halves of that out loud rather than implying the number
 * covers a face nobody here has.
 *
 * **Two of these and not the redesign's one.** The reference build draws a single 50px
 * number column, which a mock of one file can do and a unified diff cannot: a removed line
 * has no number in the new file and an added line has none in the old, so one column has
 * to either drop half the numbers or print two files' numbering in one place. Both gutters
 * are kept and both take the redesign's width.
 */
const GUTTER = 50;
const GUTTER_PADDING = 11;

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
 * 13 is the redesign's, up from a measured 10. 10 was one advance plus room to sit off
 * the code and nothing more, which is the narrowest the column can be rather than the
 * width it wants: three more pixels put the sign clear of the first character of an
 * indented line, which is where a reader looks to tell a nested block from a flat one.
 *
 * The sign is not coloured. The row's tint says the same thing and the sign is what
 * survives for a reader who cannot see it, which is the division the design system draws
 * everywhere else — the word carries the state and the colour reinforces it. Colouring
 * both would put the accent into a column of text, and the six places the accent may be
 * text are enumerated in `design/components.test.ts`.
 */
const SIGN_COLUMN = 13;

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
export const MARKER_COLUMN = 11;

/**
 * The two rungs a path label is drawn at, as whole style objects rather than a value
 * the call site hands in.
 *
 * A `fontSize` holding a variable is a font size nothing can measure, and
 * `design/type-floor.test.ts` says so out loud rather than skipping it: its scan reads
 * every `fontSize` in `ui/src` and requires each one to resolve to a literal or to a
 * `--text-*` token it can look up. So the choice is a key and each rung is written where
 * the scan can read it.
 */
const PATH_LABEL_SIZE = {
  /** In a dense list of paths, where a path is furniture beside the thing it names. */
  meta: { fontSize: "var(--text-meta)" },
  /** In Review's diff header, where the path is the one thing the panel is about. */
  control: { fontSize: "var(--text-control)" },
} as const;

/**
 * A path with its directory allowed to give way and its name not.
 *
 * The geometry and the argument are `.path-label` in the stylesheet. What is decided
 * here is where the cut falls: the last `/`, with the separator kept on the directory
 * so the two halves rejoin without one. A path with no separator is all name, which is
 * a file at the root of the project and is drawn exactly as it reads.
 *
 * `size` is which of the two rungs above, because the three surfaces that draw this draw
 * it in two places for a reason: in a list of paths it is furniture, and in Review's diff
 * header it is the subject.
 *
 * No `title` of its own — the row that holds one of these carries the whole path in
 * its own, and a nested tooltip is a second answer to a question already answered.
 */
export function PathLabel({
  path,
  className,
  size = "meta",
}: {
  path: string;
  className?: string;
  size?: keyof typeof PATH_LABEL_SIZE;
}) {
  const cut = path.lastIndexOf("/");
  const dir = cut < 0 ? "" : path.slice(0, cut + 1);
  const name = cut < 0 ? path : path.slice(cut + 1);

  return (
    <span
      className={`path-label mono grow${className ? ` ${className}` : ""}`}
      style={PATH_LABEL_SIZE[size]}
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
      // No horizontal scroller, because nothing overflows: the code wraps.
      //
      // It was `white-space: pre` inside one scroller here, and before that a scroller on
      // every *line* — which is invisible on a machine set to overlay scrollbars and
      // ruinous on one set to *Show scroll bars: Always*, where macOS drew a persistent
      // grey bar inside every line long enough to overflow. Reported as "diffs and reviews
      // are fucked up in the display", with a screenshot of exactly that.
      //
      // `pre-wrap` is the redesign's answer and it settles the whole class of defect: a
      // long line becomes two rows instead of a reason to scroll, so the panel has one
      // axis and the tint of a wrapped line covers both of its rows. What it costs is that
      // a wrapped line is two rows deep, which is why the side-by-side rendering below
      // keeps `pre` — there the two halves have to stay opposite one another.
      style={{ fontSize: "var(--font-mono-size)", lineHeight: DIFF_LINE_HEIGHT }}
    >
      {hunk.lines.map((line, i) => (
        <div
          key={i}
          className="row"
          style={{
            background: bgFor(line.kind),
            gap: 0,
            // The gutters sit on the first line of a wrapped block rather than floating
            // in the middle of it, which is what `.row`'s own centring would do.
            alignItems: "baseline",
          }}
        >
          <span
            className="meta dim tabular"
            style={{ width: GUTTER, flex: "none", textAlign: "right", paddingRight: GUTTER_PADDING }}
          >
            {line.old_lineno ?? ""}
          </span>
          <span
            className="meta dim tabular"
            style={{ width: GUTTER, flex: "none", textAlign: "right", paddingRight: GUTTER_PADDING }}
          >
            {line.new_lineno ?? ""}
          </span>
          <span className="meta" style={{ width: SIGN_COLUMN, flex: "none" }}>
            {signFor(line.kind)}
          </span>
          <span
            style={{
              flex: "1 1 0",
              minWidth: 0,
              whiteSpace: "pre-wrap",
              // A minified bundle, a base64 blob and a long path have no space to break
              // at, and `pre-wrap` alone leaves those overflowing a panel that no longer
              // scrolls sideways. Breaking mid-token is the lesser of the two: the
              // characters are all on screen either way round.
              overflowWrap: "anywhere",
            }}
          >
            {line.content}
          </span>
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
      //
      // That last sentence is why the unified view's `pre-wrap` stops here: a wrapped
      // line is two rows tall, and one half wrapping while the other does not is the two
      // columns drifting out of step from that line down.
      style={{
        fontSize: "var(--font-mono-size)",
        lineHeight: DIFF_LINE_HEIGHT,
        display: "flex",
        alignItems: "stretch",
      }}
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
          borderRight: "1px solid var(--tervin-hairline)",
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
            <span className="meta dim tabular" style={SIDE_GUTTER}>
              {row.left?.old_lineno ?? ""}
            </span>
            {/* The sign the unified view has drawn since it existed. Without it, a context
                line and a removed line differ only by a tint — a colour-only distinction
                that DESIGN.md sets deliberately faint, and nothing at all to a screen
                reader. The two views are two renderings of one parsed hunk, which this
                file's opening paragraph says. */}
            <span className="meta" style={{ display: "inline-block", width: SIGN_COLUMN }}>
              {row.left ? signFor(row.left.kind) : " "}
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
            <span className="meta dim tabular" style={SIDE_GUTTER}>
              {row.right?.new_lineno ?? ""}
            </span>
            <span className="meta" style={{ display: "inline-block", width: SIGN_COLUMN }}>
              {row.right ? signFor(row.right.kind) : " "}
            </span>
            {row.right?.content ?? ""}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Diff backgrounds are tinted, not saturated: the text has to stay readable.
 *
 * Green for added and the accent for removed, at 11%, which is the redesign's pair. Red
 * is what removed used to be, and losing it is the point rather than a side effect: the
 * palette rations colour to two — the accent, which means *this needs you*, and green,
 * which means *gated or passed* — and a diff has exactly two states to tell apart. A red
 * that appears on every removed line in every diff is a red that has stopped meaning
 * "failed" by the time it turns up on a test result.
 *
 * 11% and not the 14% these were: the accent is a stronger hue than the red it replaces,
 * and the pair has to sit under the code rather than beside it. The sign column carries
 * the same fact for a reader who cannot see either.
 */
function bgFor(kind: api.DiffLineKind): string {
  switch (kind) {
    case "added":
      return "color-mix(in srgb, var(--tervin-green) 11%, transparent)";
    case "removed":
      return "color-mix(in srgb, var(--tervin-accent) 11%, transparent)";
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
