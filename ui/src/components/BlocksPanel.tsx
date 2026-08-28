/**
 * Tervin Blocks.
 *
 * Rows are quiet by default: type, spacing, and a small status marker rather
 * than a card per command. Colour appears only on the status dot and on real
 * failures, so a screen of ordinary work stays calm and a failure is findable.
 *
 * Rows render from `BlockSummary`, which carries a bounded preview. Full output
 * is fetched only when a row is expanded — a history list must never drag a
 * quarter-megabyte per row across the IPC boundary.
 *
 * ## Two ways a row can open, and the caller picks
 *
 * By default a press opens the body *under* the row: the metadata, the note field, the
 * output with its gutter, and the three actions. That pushes every row below it down the
 * page, which is fine in a column with nothing beside it and is what every caller but
 * one gets.
 *
 * History passes `onSelect`, and its presence is the switch: the press then reports the
 * row and draws nothing, because History is putting the detail in zone 4 where opening it
 * moves no rows. The panel deliberately does not know why — `historyDetailPlace` in the
 * store decides whether zone 4 can take a detail at all, and History hands over
 * `onSelect` only when the answer is yes. So the inline body is not a legacy path: it is
 * what this panel does with no panel beside it, and what History itself falls back to at
 * a window too narrow for one.
 */

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import * as api from "../lib/api";
import {
  describeError,
  noteClipboardText,
  useWorkspace,
  type PaneProgressShown,
  type RunningBlock,
} from "../lib/store";
import { t } from "../lib/strings";
import { Shortcut } from "./Shortcut";
import { writeToPane } from "./TerminalPane";

/**
 * How often the elapsed times in the Running group are redrawn, in milliseconds.
 *
 * One second, because that is the resolution the times are shown at — a faster tick
 * would repaint identical text, and a slower one would show a stale number for longer
 * than it takes to notice. The interval exists only while something is running, so an
 * idle workspace has no timer at all: this is a clock, not an animation.
 */
const ELAPSED_TICK_MS = 1000;

/**
 * Lines an expanded Block draws a numbered gutter for.
 *
 * A gutter costs a row, a button and a text node per line, against one text node for
 * the whole output without it — so a build log of a hundred thousand lines would spend
 * a visible pause building rows nobody scrolls to. Two thousand covers every output
 * anybody picks a range out of by eye, and it is also the widest the gutter can be
 * asked to draw: four digits, which is what `GUTTER_WIDTH` is sized for. Past it the
 * output renders as plain text and says so, with any annotations listed under it rather
 * than drawn on it.
 */
const ANNOTATABLE_LINES = 2000;

/**
 * Width of the line-number gutter, in pixels.
 *
 * Four digits of the mono face at `--text-meta`, right-aligned, which is exactly as far
 * as `ANNOTATABLE_LINES` can count. One constant rather than two literals: the note
 * drawn under an annotated region is indented by the same number so it lines up with
 * the text it is about, and the two drifting apart is a misalignment nothing would
 * catch.
 */
const GUTTER_WIDTH = 40;

/**
 * Width of the host column on a Block row, in pixels.
 *
 * Two of the names in it are Tervin's own — `local`, which the builder records when OSC 7
 * never said otherwise, and `unknown`, which `hostLabel` draws for a Block whose host was
 * never reported — and `unknown` is the wider at 48.3px of the bundled mono at
 * `--text-meta`. Everything else is a machine name somebody else's network chose, which no
 * width can bound, so 72 leaves three characters of headroom past the longer of the two and
 * holds the ten-character names people actually give machines (`staging-02`); anything
 * longer truncates with the whole name in its `title`, which is the same answer the Deck's
 * runtime column gives to a string Tervin does not choose. `design/columns.test.ts`
 * measures the two names against this number in the face that draws them.
 */
const HOST_COLUMN = 72;

/**
 * Commands whose Guided sentence is remembered, at most.
 *
 * The classifier is a split and a table of rules over one line of text with no process,
 * no database and no filesystem behind it, so this is not a cache for speed — one call
 * per row would be affordable. It is a cache for *repetition*: a history list is mostly
 * the same twenty commands over and over, and without it a screen of Blocks asks the
 * same question of the same string forty times.
 *
 * 512 because a Block query returns at most a few hundred rows and the distinct commands
 * within them are far fewer, so this holds a whole screen's worth several times over
 * while staying a few tens of kilobytes. Oldest-first eviction, which a `Map` gives for
 * nothing by preserving insertion order.
 */
const EXPLANATION_CACHE_ENTRIES = 512;

/**
 * Answers already asked for, keyed by the command and the directory it ran in.
 *
 * The *promise* rather than the answer, which is the difference between a cache that
 * works and one that looks like it does. Every row of a freshly rendered list asks at
 * the same time, before any answer exists, so a map of settled values would miss on all
 * forty rows of the same command and only start helping on a later render.
 */
const explanations = new Map<string, Promise<string | null>>();

/**
 * Ask the classifier what this command does, at most once per command and directory.
 *
 * A failed read is forgotten rather than remembered. Caching a rejection would silence
 * that command for the life of the window because the host was gone for one frame, and
 * the next row that wants it is the natural retry.
 */
function explanationFor(command: string, cwd: string): Promise<string | null> {
  // A tab, because it is the one character a shell will not hand back inside either
  // half: `cwd` comes from OSC 7 and the command from a Block record, and a key built
  // with a space would make `~/a b` + `ls` and `~/a` + `b ls` the same question.
  const key = `${cwd}\t${command}`;
  const asked = explanations.get(key);
  if (asked !== undefined) return asked;

  const answer = api.commandInspect(command, cwd).then((inspection) => inspection.explanation);
  answer.catch(() => explanations.delete(key));

  if (explanations.size >= EXPLANATION_CACHE_ENTRIES) {
    const oldest = explanations.keys().next();
    if (!oldest.done) explanations.delete(oldest.value);
  }
  explanations.set(key, answer);
  return answer;
}

/**
 * Whether a Block can be explained against this machine.
 *
 * `local` and the empty string are both answered yes, and that is a statement about what
 * can safely be *asked* rather than about where the command ran: `command_inspect`
 * expands this machine's alias table, so the question is whether reading the command that
 * way could mislead. A Block with no host recorded is one this shell never saw named, and
 * the ordinary reason for that is a pane that ran here before OSC 7 said anything.
 *
 * `hostLabel` deliberately splits the two apart, because what is drawn is a different
 * question — see the note there.
 */
function recordedHere(host: string): boolean {
  return host === "" || host === "local";
}

/**
 * What a Block's host is called in the column that draws it.
 *
 * The empty string is `unknown` and never `local`. `recordedHere` above folds the two
 * together and is right to, but a *label* is a claim: a Block written before OSC 7 said
 * anything might have run on the far side of an `ssh` that never loaded the hook, and
 * writing `local` on it would be Tervin naming a machine nothing observed.
 *
 * Unknown is a label and not a filter value, which is the honest shape of it: `all_hosts`
 * in `block-engine` excludes the empty string, so there is no option to select and no
 * sentinel invented to make one. The filter's own `title` in `HistorySurface` says so.
 *
 * Not `describeHost` from the store: that one turns `local` into "this machine" for a
 * sentence, and a column of machine names is not a sentence.
 */
function hostLabel(host: string): string {
  return host === "" ? "unknown" : host;
}

/**
 * The one sentence Guided mode draws under a command, or null.
 *
 * Null at every other level without asking, so Standard and Expert cost no IPC at all —
 * and null in Guided too until the answer arrives, and for every command the classifier
 * has nothing to say about, which is most of them.
 *
 * `cwd` is part of the question and part of the key: `rm -rf .` deleting the whole
 * project is a different sentence from `rm -rf .` deleting a directory, and the Block
 * recorded the directory it ran in precisely so this can be asked correctly.
 *
 * Null for a Block recorded on another host, and that is honesty rather than thrift.
 * `command_inspect` expands *this* machine's alias table before it classifies, so a
 * `deploy` that ran on `build-07` would be read as whatever `deploy` is aliased to here
 * — `kubectl apply --context prod` on the laptop, an unrelated script on the host — and
 * the row would carry a confident sentence about a command that never ran there. The
 * completion strip that normally consumes this parse draws `expansion` beside it, so the
 * substitution is at least visible; one line under a Block has nowhere to put that. The
 * honest answer for a Block from somewhere else is no sentence at all.
 */
function useGuidedExplanation(command: string, cwd: string, host: string): string | null {
  const guided = useWorkspace((s) => s.disclosure === "guided");
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    if (!guided || command === "" || !recordedHere(host)) {
      setText(null);
      return;
    }
    let live = true;
    explanationFor(command, cwd)
      .then((answer) => {
        if (live) setText(answer);
      })
      // Swallowed, and `docs/INDICATION.md` section 8 carries the reason: an explanation
      // that could not be fetched is drawn exactly as an explanation that does not exist,
      // which is the ordinary case on most rows. A notice per unexplained Block would put
      // one sentence on the notice rail per command in the history.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [guided, command, cwd, host]);

  return guided ? text : null;
}

interface Props {
  /**
   * Client-side narrowing to failures.
   *
   * Separate from the store filter on purpose: the caller has usually already asked
   * the backend for failures, and this keeps the rendered set consistent with the
   * toggle even before the query returns.
   */
  failuresOnly?: boolean;
  /**
   * Whether each row names the machine it was recorded on.
   *
   * Off unless the caller knows the host vocabulary, and raised by History at the same
   * threshold that puts the host filter on screen: below two machines every row carries
   * the same name, and a column whose every cell reads `local` is a column rather than an
   * answer — which is the argument the host chip this replaced made for drawing nothing at
   * all. The column and the control that acts on it appear together.
   */
  hostColumn?: boolean;
  /**
   * Whether a filter is narrowing what the store holds.
   *
   * `s.blocks` is a query result rather than the archive, so an empty one means either
   * "nothing was ever recorded" or "your filter matched nothing" and this panel cannot
   * tell which — only the surface that built the query knows. Off by default, which is
   * the first-run reading and the safe one: a caller that forgets to pass it says the
   * teaching sentence, not a claim about a filter it never applied.
   */
  filtered?: boolean;
  /**
   * The rows to draw, when the caller has narrowed the store's list further.
   *
   * `s.blocks` by default, which is every caller that does its narrowing in SQL. History
   * has three chips that do not — Failed, Slow and Noted filter the rows already in hand,
   * precisely so the count each chip carries is the count of what pressing it leaves —
   * and a panel reading the store directly would draw the rows those chips excluded under
   * a number that excluded them.
   */
  blocks?: readonly api.BlockSummary[];
  /**
   * Something to draw above a row, when the caller groups the list.
   *
   * Called for every row with the row, its index and the whole list, and drawn when it
   * answers with something — so which rows begin a group is the caller's question and
   * this panel does not have an opinion about it. The list is passed because the answer
   * usually depends on the row before this one and on how many rows the group holds, and
   * a caller computing that against its own copy would be grouping a list this panel
   * might have filtered.
   */
  groupHeader?: (
    block: api.BlockSummary,
    index: number,
    blocks: readonly api.BlockSummary[],
  ) => ReactNode;
  /**
   * The row drawn as the current one, when the caller is showing detail somewhere else.
   *
   * Read only in selection mode — see {@link Props.onSelect}. An id naming a row that is
   * not in `blocks` marks nothing, which is the honest rendering of a selection the
   * current query does not hold.
   */
  selectedId?: string | null;
  /**
   * Where a press goes, when the caller is drawing the detail itself.
   *
   * Its **presence** is the mode switch, and that is deliberate rather than a `boolean`
   * beside it: a caller that has nowhere to put a detail cannot accidentally ask for
   * selection, because asking for it means handing over the function that receives one.
   *
   * Absent — every caller but History, and every test that renders this panel bare — a
   * press opens the body under the row, which is what this panel has always done. That
   * rendering is not deprecated and is not a fallback for a missing feature: it is the
   * only one that works in a column with nothing beside it, and History itself falls
   * back to it whenever zone 4 cannot take the detail. `historyDetailPlace` in the store
   * decides which, and this panel deliberately does not know why.
   *
   * Present, the body is never drawn: the press reports the row and the caller draws it.
   * The list then does not reflow, which is the whole point — the row under the pointer
   * stays under the pointer.
   */
  onSelect?: (blockId: string) => void;
}

/**
 * Renders Blocks. Owns no query.
 *
 * This panel deliberately does **not** call `refreshBlocks`. It used to, while also
 * being embedded in a surface that filtered — so two components wrote `blockFilter`
 * and each re-triggered the other. Whoever mounts this owns the query; the panel
 * renders whatever is in the store.
 */
export function BlocksPanel({
  failuresOnly = false,
  hostColumn = false,
  filtered = false,
  blocks: given,
  groupHeader,
  selectedId = null,
  onSelect,
}: Props) {
  const s = useWorkspace();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [fullOutput, setFullOutput] = useState<Record<string, string>>({});
  /**
   * Why the full output is not here, when it is not.
   *
   * This used to be swallowed, and the preview rendering in its place was close enough
   * that nobody had to know. It stopped being close enough once annotations existed: a
   * line number is counted over the full output, so a Block whose output could not be
   * read has no gutter and no way to annotate it — and a control that is simply absent
   * reads as a bug in the panel rather than as a missing file.
   */
  const [outputError, setOutputError] = useState<Record<string, string>>({});

  const listed = given ?? s.blocks;
  const blocks = useMemo(
    () => (failuresOnly ? listed.filter((b) => b.status === "failed" || b.error_count > 0) : listed),
    [listed, failuresOnly],
  );

  /**
   * What is running right now, newest first.
   *
   * Not from `s.blocks`: that list is a SQLite query and a Block is only written when
   * it finishes, so nothing in it is ever running. These come from the live registry
   * that the panes feed, which is the only place a running command exists.
   *
   * Hidden under "failures only" — a command that has not finished has no outcome to
   * fail, and showing it under that filter would answer a different question.
   */
  const running = useMemo(
    () =>
      failuresOnly
        ? []
        : Object.values(s.runningBlocks).sort((a, b) => b.startedAt - a.startedAt),
    [s.runningBlocks, failuresOnly],
  );

  async function expand(block: api.BlockSummary) {
    if (expanded === block.id) {
      setExpanded(null);
      return;
    }
    setExpanded(block.id);
    if (!fullOutput[block.id]) {
      try {
        const text = await api.blockOutput(block.id);
        setFullOutput((prev) => ({ ...prev, [block.id]: text }));
        setOutputError((prev) => {
          if (!(block.id in prev)) return prev;
          const next = { ...prev };
          delete next[block.id];
          return next;
        });
      } catch (e) {
        // The spill file may have been cleaned up; the preview still shows, and now
        // says why it is all there is.
        setOutputError((prev) => ({ ...prev, [block.id]: describeError(e) }));
      }
    }
  }

  /**
   * The row a Tab into this list lands on, in selection mode.
   *
   * A roving tabIndex rather than every row at 0, and the two modes differ here because
   * they are different widgets. With the body under the row, each row is a disclosure and
   * Tab walking every one of them is right. With the detail in a panel, the list is a
   * cursor over a set — pressing a row does not add anything to walk past — and forty
   * stops between the search box and the panel is a keyboard trap made of ordinary rows.
   *
   * The first row when nothing is selected, so the list is never a region Tab cannot
   * enter; and the first row again when the selection names something this query did not
   * return, which is the same answer for the same reason.
   */
  const rovingId =
    onSelect === undefined
      ? null
      : (blocks.some((b) => b.id === selectedId) ? selectedId : blocks[0]?.id) ?? null;

  /**
   * Every drawn row's line element, so a key press can move the focus to its neighbour.
   *
   * A map rather than walking the DOM, because the rows are not siblings: a group header
   * is drawn between them by `groupHeader`, and `nextElementSibling` would land on the
   * heading. Registered by ref and deleted on unmount, so a row the query dropped leaves
   * nothing behind for `ArrowDown` to focus.
   */
  const rows = useRef(new Map<string, HTMLDivElement>());

  /**
   * Move the selection by a row, and take the focus with it.
   *
   * Clamped rather than wrapped: this list is newest-first and unbounded at the bottom,
   * so `ArrowDown` at the end jumping to the newest command would be the one keystroke
   * that loses your place. The press is still consumed at the ends, which is what stops
   * the arrow scrolling the panel out from under a selection that did not move.
   *
   * `.focus()` is called on an element React is about to give `tabIndex={-1}`, and that
   * is fine and deliberate: a programmatic focus does not consult the tab order, and by
   * the time the user presses Tab the render has moved the 0 to the row now selected.
   */
  function moveSelection(from: number, key: string): boolean {
    if (onSelect === undefined) return false;
    const to =
      key === "ArrowDown"
        ? from + 1
        : key === "ArrowUp"
          ? from - 1
          : key === "Home"
            ? 0
            : key === "End"
              ? blocks.length - 1
              : null;
    if (to === null) return false;
    const target = blocks[Math.max(0, Math.min(blocks.length - 1, to))];
    if (target === undefined) return true;
    // A move that lands where it started is not a press, and the difference is not
    // cosmetic: History reads a press on the selected row as *deselect*, so reporting a
    // clamped `ArrowDown` at the last row would empty the panel — the arrow that cannot
    // go anywhere would be the one that loses the thing you were reading.
    if (target.id !== selectedId) onSelect(target.id);
    rows.current.get(target.id)?.focus();
    return true;
  }

  return (
    <div className="col" style={{ minHeight: 0, height: "100%" }}>
      <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
        {running.length > 0 && (
          <>
            <div className="panel-header">
              <span className="label">Running</span>
              <span className="meta">
                {running.length === 1 ? "1 command" : `${running.length} commands`}
              </span>
            </div>
            {running.map((r) => (
              <RunningRow key={r.blockId} running={r} />
            ))}
          </>
        )}

        {blocks.length === 0 ? (
          // Only when there is genuinely nothing: a running command is a Block, so this
          // sentence under a Running group would be a contradiction on one screen.
          running.length === 0 &&
          (filtered ? (
            // A machine holding a year of history reads as one holding none the moment a
            // filter matches nothing, and the first-run sentence then sends the reader off
            // to set up shell integration that is already working. The way out is the box
            // above, not the setup below. PromptHistory already splits these two.
            //
            // The row rather than its members, and the members are why. Eight inputs can
            // raise `filtered` now, four of them are drawn only when they have a
            // vocabulary to offer, and the sentence used to list three of the eight by
            // name — so a reader who had narrowed by a tag chip was told to switch off
            // three buttons that were all already off, which is a route that does
            // nothing. Naming a control that is not on the screen is the defect this
            // sentence exists to avoid, and a list that has to be kept in step with a
            // row of chips in another file is the way it comes back.
            <div className="empty">
              No Blocks match this filter. Clear the search box above, or turn off the
              chips beside it — any one of them can be the one holding this list empty.
            </div>
          ) : (
            <div className="empty">
              No Blocks yet.{" "}
              <Shortcut action="pane.new" otherwise="New pane in the command palette" />{" "}
              opens a shell, and a Block is created for each command you run in it. That
              needs shell integration — Settings → Shell integration shows the one line
              it adds and why.
            </div>
          ))
        ) : (
          blocks.map((block, index) => (
            <Fragment key={block.id}>
              {groupHeader?.(block, index, blocks)}
              <BlockRow
                block={block}
                // Never both. In selection mode the body is the caller's to draw, and a
                // row that both marked itself current *and* opened underneath would put
                // the same output in two places and reflow the list to do it.
                expanded={onSelect === undefined && expanded === block.id}
                selected={onSelect !== undefined && selectedId === block.id}
                output={fullOutput[block.id]}
                outputError={outputError[block.id]}
                hostColumn={hostColumn}
                tabIndex={onSelect === undefined || rovingId === block.id ? 0 : -1}
                register={(el) => {
                  if (el) rows.current.set(block.id, el);
                  else rows.current.delete(block.id);
                }}
                onMove={(key) => moveSelection(index, key)}
                onToggle={() => {
                  if (onSelect !== undefined) onSelect(block.id);
                  else void expand(block);
                }}
              />
            </Fragment>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * A command that has not finished.
 *
 * Deliberately not a `BlockRow` with fields left empty. A running command has no exit
 * code, no duration, no error count and no output total — every one of those is
 * unknown rather than zero, and a row that renders "exit 0 · 0ms" for them would be
 * inventing an outcome for something that has not had one. What it does have is a
 * command, a pane, and how long it has been going.
 */
function RunningRow({ running }: { running: RunningBlock }) {
  const pane = useWorkspace((s) => s.panes[running.paneId]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const handle = setInterval(() => setNow(Date.now()), ELAPSED_TICK_MS);
    return () => clearInterval(handle);
  }, []);

  return (
    <div className="block-row">
      <div className="row block-line">
        <span
          className="dot dot-teal"
          // `title` alone was the whole of what this said to anything but an eye: a
          // `<span>` with no role is not in the accessibility tree, so its tooltip is
          // never read and the state was carried by the colour. `role="img"` with the
          // same word is the smallest thing that puts it there.
          role="img"
          aria-label="running"
          title="running"
          style={{ transform: "translateY(-1px)" }}
        />
        <code
          className="mono truncate grow"
          title={running.command || undefined}
          style={{ fontSize: "var(--text-control)" }}
        >
          {running.command || t("block.noCommand")}
        </code>
        {/* Where it is running, not what the pane is called. Pane titles are all
            "Shell" until something retitles them, and a column of identical chips
            distinguishes nothing — the directory is what tells two `npm test` rows
            apart today. */}
        {pane && (
          <span className="chip truncate" title={pane.cwd} style={{ maxWidth: 180 }}>
            {pane.cwd.split("/").filter(Boolean).pop() ?? pane.cwd}
          </span>
        )}
        {/* The program's own progress, when the pane's program has stated one. It is
            the pane's rather than this Block's — OSC 9;4 names no command — but a
            pane runs one command at a time and this row is that command. */}
        {pane?.progress && (
          <span
            className="mono dim tabular"
            title={progressTitle(pane.progress)}
            style={{ whiteSpace: "nowrap", flex: "0 0 auto", fontSize: "var(--text-meta)" }}
          >
            {progressLabel(pane.progress)}
          </span>
        )}
        <span
          className="mono dim tabular"
          style={{ whiteSpace: "nowrap", flex: "0 0 auto", fontSize: "var(--text-meta)" }}
        >
          {formatElapsed(now - running.startedAt)}
        </span>
      </div>
    </div>
  );
}

function BlockRow({
  block,
  expanded,
  selected,
  output,
  outputError,
  hostColumn,
  tabIndex,
  register,
  onMove,
  onToggle,
}: {
  block: api.BlockSummary;
  expanded: boolean;
  selected: boolean;
  output: string | undefined;
  outputError: string | undefined;
  hostColumn: boolean;
  tabIndex: number;
  register: (el: HTMLDivElement | null) => void;
  /** A key that moves the selection, answered true when this row consumed it. */
  onMove: (key: string) => boolean;
  onToggle: () => void;
}) {
  const s = useWorkspace();
  const tone = toneForStatus(block.status);
  const explanation = useGuidedExplanation(block.command, block.cwd, block.host);

  return (
    <div
      className={`block-row${expanded ? " block-row-open" : ""}${
        selected ? " block-row-selected" : ""
      }`}
    >
      <div
        ref={register}
        className="row block-line"
        // A Block is not a card: no border, no background at rest — the hover state is
        // the only affordance. The inset is `.block-line` in `base.css`, which is also
        // what puts the dot below on the same left edge as the panel header's label.
        style={{ cursor: "pointer" }}
        onClick={onToggle}
        role="button"
        // `aria-current` and not `aria-selected`, which is the attribute this state is
        // usually spelled with and would be invalid here. `aria-selected` is only
        // defined on an `option`, `row`, `tab`, `treeitem` or `gridcell`, and the two
        // roles that would let this row take it both promise something the row is not:
        // an `option` may hold no interactive content, and this one holds a Bookmark
        // button. `aria-current="true"` is defined on any element and says the one thing
        // that is true — this is the row the panel beside the list is describing. It is
        // the same refusal `AppMenu` writes for `role="menu"`: a role claiming semantics
        // nothing honours is a capability claimed from markup.
        aria-current={selected ? "true" : undefined}
        tabIndex={tabIndex}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onToggle();
          } else if (onMove(e.key)) {
            // Only when a move was actually made. Swallowing every key here would take
            // Tab and the type-ahead a browser does over a focused list with it.
            e.preventDefault();
          }
        }}
      >
        <span
          className={`dot dot-${tone}`}
          // The row's one statement of how the command ended, and until this it was a
          // colour. Nothing else on the line says it: `exit 3` appears only for a
          // non-zero code, so a Block that succeeded and a Block still running read
          // identically to a listener — command, duration, time. Named for the reason
          // above the running dot.
          role="img"
          aria-label={block.status}
          title={block.status}
          style={{ transform: "translateY(-1px)" }}
        />
        {/* One truncated line, never wrapped. `wordBreak: break-word` with a flex
            `min-width: 0` lets this shrink to almost nothing when the siblings claim
            their width, and in a narrow pane the result is monospace text wrapping
            one character per line. The full command is in the tooltip and in the
            expanded body below, so nothing is lost by clipping here. */}
        <code
          className="mono truncate grow"
          title={block.command || undefined}
          style={{ fontSize: "var(--text-control)" }}
        >
          {block.command || t("block.noCommand")}
        </code>

        {block.tests && (
          <span className={`chip tabular tone-${block.tests.failed > 0 ? "red" : "green"}`}>
            {block.tests.failed > 0
              ? `${block.tests.failed} failing`
              : `${block.tests.passed} passed`}
          </span>
        )}
        {block.error_count > 0 && (
          <span className="chip tone-red tabular" data-testid="block-errors">
            {countOf(block.error_count, "error")}
          </span>
        )}
        {/* The other half of the same parse. It crossed the IPC boundary into `api.ts`
            and was drawn nowhere until `docs/INDICATION.md`'s re-run found it, so a build
            that ended with no errors and twelve warnings rendered identically to a clean
            one.

            Its own chip rather than folded into the errors one: they are different news
            and a row that said "12 problems" would be Tervin summarising a severity the
            compiler was explicit about. Amber and never red, per the state palette —
            warnings are not a failure and the exit code beside this already says which
            it was. Drawn only above zero, for the errors chip's reason: "0 warnings" on
            every row is a column rather than an answer. */}
        {block.warning_count > 0 && (
          <span className="chip tone-amber tabular" data-testid="block-warnings">
            {countOf(block.warning_count, "warning")}
          </span>
        )}
        {/* Who ran it. In a mixed list this is the difference between "I did that" and
            "an agent did that", which changes how a failure is read. */}
        {block.thread_id !== null && (
          <span className="chip" title="Run by an agent, not typed in a pane">
            agent
          </span>
        )}
        {block.ports.length > 0 && (
          <span className="chip tabular" title="Ports mentioned in output">
            :{block.ports[0]}
          </span>
        )}
        {/* Where it ran, as a column rather than the chip this was.

            A chip appeared only when the host was not this machine, so `local` and a
            Block whose host was never reported drew the same nothing — and History, whose
            whole description is *every command, every host*, could not tell them apart.
            One fixed slot for the answer means two rows that ran the same command on two
            machines differ where a reader is already looking, and a hostname of any
            length truncates instead of pushing the timings off the row.

            The unreported case is drawn quieter than a real name and says in its `title`
            that nothing was observed, because `unknown` in the same ink as `beta` reads
            as a machine somebody actually called that. */}
        {hostColumn && (
          <span
            className={`mono meta truncate${block.host === "" ? " dim" : ""}`}
            data-testid="block-host"
            style={{ width: HOST_COLUMN, flex: "none" }}
            title={
              block.host === ""
                ? t("block.host.unknown")
                : t("block.host.recorded", { host: block.host })
            }
          >
            {hostLabel(block.host)}
          </span>
        )}
        <span
          className="mono dim tabular"
          style={{ whiteSpace: "nowrap", flex: "0 0 auto", fontSize: "var(--text-meta)" }}
        >
          {[
            block.exit_code !== null && block.exit_code !== 0
              ? `exit ${block.exit_code}`
              : null,
            block.duration_ms !== null ? formatDuration(block.duration_ms) : null,
            new Date(block.started_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {/* Actions appear on hover, never as a permanent toolbar. */}
        <button
          className="btn btn-xs btn-ghost block-action"
          title={block.bookmarked ? "Remove bookmark" : "Bookmark"}
          onClick={(e) => {
            e.stopPropagation();
            void api
              .blockSetBookmark(block.id, !block.bookmarked)
              .then(() => s.refreshBlocks());
          }}
          style={{
            color: block.bookmarked ? "var(--tervin-accent)" : undefined,
            opacity: block.bookmarked ? 1 : undefined,
          }}
        >
          {block.bookmarked ? "Bookmarked" : "Bookmark"}
        </button>
      </div>

      {/* Guided mode's one sentence, drawn per `DESIGN.md`'s Block entry: a muted line
          behind a 2px `--tervin-line` border. `.block-explain` is that rule, and it
          existed here in `base.css` the whole time while this call site drew a fifth
          bespoke geometry beside it — so the class the comment referred to was one
          nothing rendered. Its border sits in the gutter and its text lands on the
          command's own left edge, which the old hand-carried 18/26 pair missed by six
          pixels; the note below shares that edge, so a row carrying both reads as one
          column rather than two.

          `--text-secondary` is the 12px rung the design names, and it is the right rung
          rather than merely the right number: this is prose about a command, not mono
          metadata beside one, so it takes the secondary-body step and not `--text-meta`.

          Nothing is drawn while the classifier answers, and nothing is drawn when it has
          nothing to say — those are the same absence on purpose, and most rows are the
          second one. `docs/INDICATION.md` section 8 records why. */}
      {explanation !== null && (
        <div data-testid="block-explanation" className="block-explain">
          {explanation}
        </div>
      )}

      {/* A note on a collapsed row, drawn as itself rather than as a marker saying one
          exists. An annotation nobody can read without opening the row is an annotation
          you have to remember having written, which is the thing it was for. Hidden while
          the row is open only because the field below then holds the same words. */}
      {!expanded && block.note !== null && block.note !== "" && (
        <div
          className="block-detail truncate tone-ink2"
          title={block.note}
          // Aligned under the command rather than under the status dot: the note is
          // about the command, and a second column edge would read as a new group.
          // `.block-detail` derives that edge from the row's inset, the dot and the gap
          // instead of restating the sum, which is what put this six pixels left of the
          // command it claims to sit under.
          style={{ fontSize: "var(--text-control)" }}
        >
          {block.note}
        </div>
      )}

      {expanded && (
        // The row's own inset, not a narrower one. This is the rest of the same row
        // rather than a nested panel, so its left edge is the row's — it was 8px while
        // the row was at 17, which read as the body of an open Block being indented
        // *outwards* from the command it belongs to.
        <div style={{ padding: "0 var(--sp-6) var(--sp-4)" }}>
          <div className="row meta" style={{ gap: "var(--sp-3)", flexWrap: "wrap" }}>
            <span className="tabular">{new Date(block.started_at).toLocaleString()}</span>
            <span className="truncate" title={block.cwd}>{block.cwd}</span>
            {block.git_branch && <span>{block.git_branch}</span>}
            {block.exit_code !== null ? (
              <span className="tabular">exit {block.exit_code}</span>
            ) : (
              block.thread_id !== null &&
              block.status !== "running" && (
                // An agent ran this, and its runtime reported success or failure without
                // a status. Saying so is better than an absent field someone reads as a
                // rendering bug — and far better than a number nobody reported.
                <span title={t("block.noExitStatus.why")}>{t("block.noExitStatus")}</span>
              )
            )}
            <span className="tabular">{formatBytes(block.output_total)}</span>
            {block.output_truncated && (
              <span className="tone-amber">{truncationReason(block)}</span>
            )}
          </div>

          <NoteField block={block} />

          <OutputRegion
            block={block}
            text={output ?? block.preview}
            // Numbered only against the full output. The preview is a different text —
            // a bounded head of it — so a gutter drawn over it would anchor notes to
            // lines that are not the lines that were stored.
            numbered={output !== undefined}
            unreadable={outputError ?? null}
          />

          <div className="row" style={{ marginTop: "var(--sp-2)", gap: "var(--sp-2)", flexWrap: "wrap" }}>
            {/* Both record before the write, the way every copy out of a pane does:
                these are copies made inside Tervin, which is what the paste-history
                picker offers to give back. */}
            <button
              className="btn"
              onClick={() => {
                noteClipboardText(block.command);
                void navigator.clipboard.writeText(block.command);
              }}
            >
              Copy command
            </button>
            <button
              className="btn"
              onClick={() => {
                const text = output ?? block.preview;
                noteClipboardText(text);
                void navigator.clipboard.writeText(text);
              }}
            >
              Copy output
            </button>
            <button
              className="btn"
              title="Type this command into the focused pane, without running it"
              onClick={() => {
                const tab = s.tabs.find((t) => t.id === s.activeTabId);
                const paneId = tab?.activePaneId ?? null;
                // The same refusal App.tsx and ThreadPanel write for the same two failures:
                // a tab whose last pane closed has nowhere to put it, and a pane whose
                // supervisor this window has lost refuses the bytes.
                if (!paneId || !writeToPane(paneId, block.command)) {
                  s.pushNotice(
                    paneId === null
                      ? "No pane is focused, so there is nowhere to put the command."
                      : "The focused pane has no shell this window can reach, so nothing was typed.",
                  );
                  return;
                }
                // This panel only ever draws inside History, so a successful write lands on
                // a surface the reader is not looking at. A line written where nobody is
                // looking is consent nobody gave.
                s.setSurface("terminal");
              }}
            >
              Re-run
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The one line a person writes about a Block, and the only writer of `block_set_note`.
 *
 * Written when the field is left, and Return leaves it — never per keystroke. A note goes
 * into SQLite and into the FTS5 index in one transaction, so saving on every character
 * would mean a transaction and a re-query per letter, with a history search racing the
 * typing that is about to change its answer.
 *
 * Escape puts the stored text back. Without it there is no way out of a half-typed edit
 * except deleting it by hand, since leaving the field is what commits.
 */
function NoteField({ block }: { block: api.BlockSummary }) {
  const s = useWorkspace();
  const stored = block.note ?? "";
  const [draft, setDraft] = useState(stored);

  // The stored value wins whenever it changes underneath the field. Saving re-runs the
  // query and a new `BlockSummary` arrives; a draft left over from the previous one would
  // put the pre-save text back on screen and make the save look like it failed.
  useEffect(() => setDraft(stored), [stored]);

  async function commit(text: string) {
    const next = text.trim();
    // Nothing to write when the words did not change. This is also what keeps blurring a
    // field nobody typed in from touching the database at all.
    if (next === stored) return;
    try {
      // Null rather than "": the column is nullable, and an empty note is an annotation
      // of nothing that the search index would keep and return.
      await api.blockSetNote(block.id, next === "" ? null : next);
      await s.refreshBlocks();
    } catch (e) {
      // Said out loud rather than swallowed. The draft stays in the field, because a
      // failed write that also cleared what was typed would lose the note twice; and a
      // note that silently did not save is one you find missing months later, looking
      // for the Block it was supposed to make findable.
      s.pushNotice(describeError(e));
    }
  }

  return (
    <div style={{ marginTop: "var(--sp-2)" }}>
      <input
        value={draft}
        aria-label="Note"
        // Says where the words end up. A note is indexed with the command and the output,
        // so it is the one field here that makes a Block findable by something that was
        // never printed.
        placeholder="Add a note. Searchable in History."
        spellCheck={false}
        style={{ width: "100%" }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => void commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            // Blur rather than a second call to `commit`: leaving the field is already
            // what writes, and doing both would send the same note twice.
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            // Deliberately without a blur. React flushes this state change after the
            // handler returns, so blurring here would commit the text Escape just
            // discarded — the DOM still holds it at the moment blur would fire.
            e.preventDefault();
            setDraft(stored);
          }
        }}
      />
    </div>
  );
}

/** A range of output lines: 1-based, inclusive at both ends, exactly as stored. */
interface LineRange {
  first: number;
  last: number;
}

/** How a range is said, everywhere it is said. */
function describeRange(first: number, last: number): string {
  return first === last ? `line ${first}` : `lines ${first} to ${last}`;
}

/**
 * The output as numbered lines.
 *
 * A trailing newline ends the last line rather than starting another one, so the empty
 * string `split` leaves behind is dropped — otherwise almost every Block would draw a
 * numbered blank row at the bottom that no command produced, and every line number
 * would still be right while the count was wrong. A carriage return at the end of a
 * line is the terminal's own cursor move, not a character of the output.
 */
function splitLines(text: string): string[] {
  const lines = text
    .split("\n")
    .map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line));
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Which limit cut this Block's output short.
 *
 * Two shortfalls, and the difference matters more than the fact: a shell Block hit
 * Tervin's own capture limit, which is a setting; an agent's Block never had the whole
 * log to begin with, because the runtime reports a bounded sample. Naming the wrong one
 * sends a reader to a setting that is not involved.
 *
 * Exported because the inspector's Block card draws the same caveat about the same
 * Block, and a second copy of a sentence like this is how one of them stops being true.
 */
export function truncationReason(block: api.BlockSummary): string {
  return block.thread_id !== null ? t("block.truncated.agent") : t("block.truncated.shell");
}

/**
 * The box the output sits in, shared by both ways of drawing it so the numbered view
 * and the plain one are the same object with different contents.
 *
 * Exported for the inspector's Block card, which draws the same text on the same
 * material — an output slab written twice is the drift `.block-line`'s own note records
 * costing five different paddings across two files.
 */
export const OUTPUT_BOX: CSSProperties = {
  padding: "var(--sp-4)",
  background: "var(--tervin-bg)",
  border: "1px solid var(--tervin-line)",
  borderRadius: "var(--radius-control)",
  color: "var(--tervin-ink-2)",
  maxHeight: 320,
  overflow: "auto",
  fontSize: "var(--font-mono-size)",
  lineHeight: "var(--font-mono-line-height)",
};

/**
 * A Block's output, with the annotations written on it drawn where they point.
 *
 * The whole feature rests on one property of the anchor: a Block's output is written
 * once when the command ends and never rewritten, so "lines 2 to 4" means the same text
 * after a relaunch as it did when it was written. That is why annotation is offered here
 * and not over a pane's live scrollback, where reflow re-wraps every row and a restored
 * pane is keyed by an id minted per process — the reason is in `docs/COMPETITIVE-SPEC.md`
 * 3.6, and the refusal is deliberate rather than pending.
 *
 * Numbers are counted over the text `blockOutput` returned, which is the text below.
 * When that text is not available — the spill file is gone, or the output is longer than
 * a gutter can be drawn for — the lines are not numbered, the reason is said in words,
 * and any annotations already on the Block are listed underneath rather than dropped.
 */
function OutputRegion({
  block,
  text,
  numbered,
  unreadable,
}: {
  block: api.BlockSummary;
  text: string;
  numbered: boolean;
  unreadable: string | null;
}) {
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const [annotations, setAnnotations] = useState<api.Annotation[]>([]);
  /** Where a shift-click measures from: the line that started the selection. */
  const [anchor, setAnchor] = useState<number | null>(null);
  const [range, setRange] = useState<LineRange | null>(null);
  const [draft, setDraft] = useState("");

  const lines = useMemo(() => splitLines(text), [text]);
  const tooLong = lines.length > ANNOTATABLE_LINES;
  const gutter = numbered && !tooLong;

  const reload = useCallback(async () => {
    try {
      setAnnotations(await api.annotationList(block.id));
    } catch (e) {
      pushNotice(describeError(e));
    }
  }, [block.id, pushNotice]);

  useEffect(() => {
    void reload();
  }, [reload]);

  /** Which drawn lines carry an annotation, so a row knows whether to wear the border. */
  const covered = useMemo(() => {
    const set = new Set<number>();
    for (const a of annotations) {
      // Clamped to what is on screen. An annotation reaching past the end of the output
      // is not dropped — it is listed below with its numbers, because a note that
      // vanished would be worse than one that cannot be drawn in place.
      for (let n = a.first_line; n <= Math.min(a.last_line, lines.length); n += 1) {
        set.add(n);
      }
    }
    return set;
  }, [annotations, lines.length]);

  /** Annotations drawn under the last line of their range, in reading order. */
  const endingAt = useMemo(() => {
    const map = new Map<number, api.Annotation[]>();
    for (const a of annotations) {
      if (a.last_line > lines.length) continue;
      map.set(a.last_line, [...(map.get(a.last_line) ?? []), a]);
    }
    return map;
  }, [annotations, lines.length]);

  /** The ones with no row to sit under, listed instead of lost. */
  const unplaced = gutter ? annotations.filter((a) => a.last_line > lines.length) : annotations;

  function selectLine(line: number, extend: boolean) {
    if (extend && anchor !== null) {
      // Shift-click extends in either direction, so the second click can be above the
      // first — which is what someone does after scrolling up to find where a failure
      // started.
      setRange({ first: Math.min(anchor, line), last: Math.max(anchor, line) });
      return;
    }
    setAnchor(line);
    setRange({ first: line, last: line });
  }

  function clearSelection() {
    setAnchor(null);
    setRange(null);
    setDraft("");
  }

  async function write() {
    if (!range) return;
    try {
      // Deliberately sent as typed rather than checked for emptiness here. The store
      // owns that answer and says it in words; a second copy of the rule in the panel
      // would be a control that quietly does nothing when the two disagree.
      await api.annotationAdd(block.id, range.first, range.last, draft);
      await reload();
      clearSelection();
    } catch (e) {
      // The draft stays in the field. It is the only copy of what was typed, and the
      // range stays selected with it, so the answer to a refusal is to edit and try
      // again rather than to find the lines a second time.
      pushNotice(describeError(e));
    }
  }

  async function remove(id: string) {
    try {
      await api.annotationRemove(id);
      await reload();
    } catch (e) {
      pushNotice(describeError(e));
    }
  }

  return (
    <div style={{ margin: "var(--sp-2) 0 0 16px" }}>
      {gutter ? (
        <div className="mono" style={OUTPUT_BOX}>
          {lines.map((line, index) => {
            const n = index + 1;
            const marked = covered.has(n);
            const selected = range !== null && n >= range.first && n <= range.last;
            return (
              <div key={n}>
                <div
                  // The row's identity: which line of the stored output it is. This is
                  // the number an annotation written here will carry.
                  data-line={n}
                  style={{
                    display: "flex",
                    gap: "var(--sp-3)",
                    alignItems: "baseline",
                    // A 2px hairline in the accent, the same mark a Block wears when it
                    // is open. Transparent rather than absent when there is nothing to
                    // mark, so a line does not shift sideways as annotations arrive.
                    borderLeft: `2px solid ${marked ? "var(--tervin-accent)" : "transparent"}`,
                    background: selected ? "var(--tervin-block-hover)" : undefined,
                  }}
                >
                  {/* A bare number, not a control with a box round it: the gutter is
                      read far more often than it is clicked. The reset in base.css
                      already strips a button back to its text. */}
                  <button
                    type="button"
                    className="mono tabular dim"
                    aria-label={`Line ${n}`}
                    aria-pressed={selected}
                    onClick={(e) => selectLine(n, e.shiftKey)}
                    style={{
                      flex: "0 0 auto",
                      width: GUTTER_WIDTH,
                      textAlign: "right",
                      fontSize: "var(--text-meta)",
                      userSelect: "none",
                    }}
                  >
                    {n}
                  </button>
                  {/* A space for an empty line, so the row keeps its height and the
                      numbers beside it stay in step with the output. */}
                  <span
                    className="selectable"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                    }}
                  >
                    {line || " "}
                  </span>
                </div>
                {(endingAt.get(n) ?? []).map((a) => (
                  <AnnotationLine
                    key={a.id}
                    annotation={a}
                    indent
                    onRemove={() => void remove(a.id)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <pre
          className="mono selectable"
          style={{ ...OUTPUT_BOX, whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0 }}
        >
          {text}
        </pre>
      )}

      {gutter &&
        (range === null ? (
          <div className="meta" style={{ marginTop: "var(--sp-2)" }}>
            Click a line number to annotate it. Shift-click a second to cover a range.
          </div>
        ) : (
          <>
            <div
              className="row"
              style={{ gap: "var(--sp-2)", marginTop: "var(--sp-2)", flexWrap: "wrap" }}
            >
              <span className="label" style={{ flex: "0 0 auto" }}>
                Annotate {describeRange(range.first, range.last)}
              </span>
              <input
                className="grow"
                aria-label="Annotation"
                placeholder="What this shows"
                spellCheck={false}
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void write();
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    clearSelection();
                  }
                }}
              />
              <button className="btn btn-primary" onClick={() => void write()}>
                Save
              </button>
              <button className="btn" onClick={clearSelection}>
                Cancel
              </button>
            </div>
            <div className="meta" style={{ marginTop: "var(--sp-1)", textWrap: "pretty" }}>
              Kept against these lines of this Block's stored output, so it is still here
              after a relaunch, and searchable from History by what it says.
            </div>
          </>
        ))}

      {!numbered && unreadable !== null && (
        <div className="meta tone-amber" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          The full output could not be read: {unreadable}. Line numbers are counted over
          it, so what is above is the stored preview and there is nothing here to
          annotate.
        </div>
      )}

      {numbered && tooLong && (
        <div className="meta" style={{ marginTop: "var(--sp-2)", textWrap: "pretty" }}>
          This output is {lines.length} lines. The line gutter is drawn up to{" "}
          {ANNOTATABLE_LINES}, so annotating a region of it is not offered here.
        </div>
      )}

      {unplaced.length > 0 && (
        <div style={{ marginTop: "var(--sp-2)" }}>
          {/* Listed rather than drawn in place, and never silently absent: an
              annotation whose lines are not on screen is still an annotation, and the
              only way to remove it is to be able to see it. */}
          <div className="meta" style={{ marginBottom: "var(--sp-1)" }}>
            {gutter
              ? "Annotations pointing past the end of this output"
              : "Annotations on this Block"}
          </div>
          {unplaced.map((a) => (
            <AnnotationLine
              key={a.id}
              annotation={a}
              indent={false}
              onRemove={() => void remove(a.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * One annotation, in the register `.block-explain` uses for a Block's own second line:
 * a 2px hairline and quiet text, no card and no icon.
 *
 * A note a trigger wrote is drawn in the same place and the same way as one somebody
 * typed, with its trigger named in front of the line that matched. That sameness is the
 * decision: the mark on a matched line *is* the hairline this row already draws over an
 * annotated range, rather than a second kind of decoration living somewhere else.
 *
 * There is deliberately no live decoration in the pane. `docs/COMPETITIVE-SPEC.md` 3.6
 * already refuses a note on scrollback no command owns, because a pane has no anchor
 * that survives a reflow or a restore; and a match arrives as an event on a different
 * transport from the bytes it matched, so it cannot be ordered against them — which is
 * why the pane reads `133;B` out of the byte stream in the renderer rather than being
 * told about it. A highlight painted from an event would land wherever the pane had got
 * to by the time it arrived.
 */
function AnnotationLine({
  annotation,
  indent,
  onRemove,
}: {
  annotation: api.Annotation;
  indent: boolean;
  onRemove: () => void;
}) {
  const where = describeRange(annotation.first_line, annotation.last_line);
  const captured = api.capturedMatch(annotation.text);
  return (
    <div
      className="row"
      style={{
        gap: "var(--sp-3)",
        alignItems: "baseline",
        // Indented to the text column when it is drawn under its lines, so it reads as
        // being about them rather than as a new group starting at the gutter.
        marginLeft: indent ? GUTTER_WIDTH : 0,
        // `--sp-0` above and below, where it was 2 above and 3 below. The asymmetry
        // carried no argument and this line sits on a baseline, so the extra pixel was
        // doing nothing a reader could name.
        padding: "var(--sp-0) 0 var(--sp-0) var(--sp-3)",
        borderLeft: "2px solid var(--tervin-accent)",
        fontSize: "var(--text-secondary)",
        color: "var(--tervin-ink-2)",
      }}
    >
      {captured ? (
        <>
          {/* The fixed word is machine vocabulary and wears `.tag`; the name beside it
              is the user's own phrase and keeps its case, one step brighter because it
              is the part that identifies which trigger claimed this line. */}
          <span className="tag dim" style={{ flex: "0 0 auto" }}>
            Trigger
          </span>
          <span style={{ flex: "0 0 auto", color: "var(--tervin-ink)" }}>
            {captured.trigger}
          </span>
          <span className="grow" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {captured.text}
          </span>
        </>
      ) : (
        <span className="grow" style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {annotation.text}
        </span>
      )}
      <span
        className="mono dim tabular"
        style={{ flex: "0 0 auto", fontSize: "var(--text-meta)" }}
      >
        {where}
      </span>
      <button
        className="btn btn-xs btn-ghost"
        aria-label={`Remove the annotation on ${where}`}
        onClick={onRemove}
      >
        Remove
      </button>
    </div>
  );
}

/**
 * A count and a noun that agrees with it — `1 error`, `2 errors`.
 *
 * Shared by the two diagnostic chips rather than written twice. The errors chip
 * interpolated the count straight into `errors` and so read "1 errors"; the warnings
 * chip added beside it could only copy that or disagree with its neighbour on one row.
 *
 * Exported for the inspector's Block card, which draws the same two chips about the same
 * Block. A third interpolation is a third chance at "1 errors".
 */
export function countOf(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/**
 * What a pane's OSC 9;4 progress reads as, wherever it is shown.
 *
 * One function for the running Block row and the tab, so the two cannot disagree
 * about the same program. The rules are the honesty rule applied to a number:
 * a percentage appears only when the program stated one, `indeterminate` is
 * activity with no number — nothing determinate may be drawn from a state that
 * carries none — and an error says it is one. No bar is drawn anywhere: the word
 * or the number is the whole rendering.
 */
export function progressLabel(progress: PaneProgressShown): string {
  switch (progress.state) {
    case "percent":
      return `${progress.percent}%`;
    case "error":
      return progress.percent === null ? "error" : `error · ${progress.percent}%`;
    case "paused":
      return progress.percent === null ? "paused" : `paused · ${progress.percent}%`;
    case "indeterminate":
      return "working";
  }
}

/** The fuller sentence for a tooltip, always attributing the claim to the program. */
export function progressTitle(progress: PaneProgressShown): string {
  switch (progress.state) {
    case "percent":
      return `The program reports ${progress.percent}% done, by its own count`;
    case "error":
      return progress.percent === null
        ? "The program reports its operation failed"
        : `The program reports its operation failed at ${progress.percent}%`;
    case "paused":
      return progress.percent === null
        ? "The program reports it is paused"
        : `The program reports it is paused at ${progress.percent}%`;
    case "indeterminate":
      return "The program reports activity and stated no amount, so no percentage can be shown";
  }
}

export function toneForStatus(status: api.BlockStatus): string {
  switch (status) {
    case "succeeded":
      return "green";
    case "failed":
      return "red";
    case "interrupted":
      return "amber";
    case "running":
      return "teal";
    default:
      return "muted";
  }
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

/**
 * How long a running command has been going.
 *
 * Whole seconds, unlike `formatDuration`'s tenths: this is redrawn once a second, and a
 * fractional part would either be stale for most of its life or invite a faster tick to
 * keep it honest. Negative is clamped to zero rather than shown — a clock that stepped
 * backwards would otherwise render "-1s".
 */
function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
