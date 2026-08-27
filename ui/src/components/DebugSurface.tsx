/**
 * Debug: the live event feed, and the diagnostics dock under it.
 *
 * The redesign makes this a surface of its own rather than *Terminal with a log tab*.
 * The tab strip is gone from here: tabs belong to the panes, the panes are on the
 * Terminal surface, and a strip drawn over a log was a row of controls for a region
 * three surfaces away. What replaces it is the shape every surface now has — a header, a
 * row of filter chips, and one region under them.
 *
 * The feed is drawn on the page rather than in the well, and that is a reversal worth
 * stating because the file used to argue the other way. Paper Chrome had two wells and
 * the redesign keeps exactly those two: the terminal, and the darker one an alternate
 * screen takes over. A log is Tervin's own prose about what it saw, not a program
 * drawing into a grid, so it is chrome — a hairline frame on the page ground, in the
 * chrome's own inks, with the chrome's own accent on the chips above it.
 *
 * ## What it shows, and what it does not
 *
 * Every line comes from `lib/logfeed`, which classifies what this window already
 * receives: the thread event stream including `runtime.unclassified`, and PTY lifecycle.
 * A source that has produced nothing is **absent from the filter rather than offered
 * empty** — `sourcesPresent` is what the control is built from — because a source listed
 * at zero is indistinguishable on screen from one that is broken.
 *
 * Two absences, stated because a silent one is a defect:
 *
 * - **A line's stashed payload is not openable from here.** `LogLine.raw` carries the
 *   pointer `api.eventRawPayload` answers for. The row now says the payload was kept —
 *   that is the whole of what `runtime.unclassified` means and it used to be invisible —
 *   but the thing that *opens* one is the Bridge tab, where the unclassified events are
 *   counted per runtime. A viewer here would be a second one.
 * - **The feed carries no `osc.progress` history.** A program's own percentage arrives
 *   on `pane://progress` and `TerminalPane` puts it on the pane, where it stands only
 *   while the program stands by it. Nothing writes it into the ring, so what is drawn
 *   here is the claim that is standing now, above the history rather than inside it — a
 *   percentage in a scrolled-back log would be a number about a process that has moved
 *   on. {@link StatedProgress} is that strip, and it draws a number and never a bar.
 *
 * ## The dock under it
 *
 * Inside the frame rather than beside it. The feed and the dock are one bordered region
 * with a rule across it, which is what the redesign draws and what the two of them are:
 * the dock is what the commands in the feed *parsed into*, and a second frame under the
 * first read as a detached strip that happened to be nearby. The edge is written at the
 * call site because it belongs to this arrangement and not to the band — Review's copy
 * sits between two unbordered regions and draws no top rule at all.
 *
 * `.diagnostics-dock` takes `--review-dock-h`, the token Review's dock reads, because
 * the rule is that the two layout modes do not each invent a dock geometry. What it
 * draws is `block-engine`'s parsed diagnostics — grouped by severity, each group a count
 * and a state word, collapsed below the highest severity present — and it draws the
 * parser's model rather than a second opinion about it. `DiagnosticsDock` below carries
 * the rest, including the two things it cannot do and says so instead of faking.
 *
 * ## Three behaviours that are the surface rather than decoration
 *
 * **A filter says what it excluded.** `312 lines · 40 hidden by filter` is drawn from
 * the same pass that produced the rows, so the two numbers cannot disagree. A filter
 * that silently drops lines is the same failure as the app doing something and not
 * saying so — and it is why the settings are *chips* and not a menu. Every severity and
 * every source that has spoken is a word on the row with its own pressed state, because
 * a `<select>` shows one word and hides the rest behind a click: "what is this hiding"
 * then costs an interaction to answer, on the one surface whose job is answering it.
 *
 * **A route that resolves and a route that does not are two facts, not one.** The dock
 * says which each row is, in words, on the row. A path the parser saw on disk is a link
 * marked `opens in Review`; one it did not is a control the browser itself refuses,
 * drawn at half strength and marked `no route`. Hiding the second would leave the reader
 * to conclude the diagnostic had no location at all, which is a third fact and the wrong
 * one.
 *
 * **The viewport does not move while you are scrolled up.** New lines append and the
 * view follows only when it was already at the live end — `atLiveEnd`, asked before the
 * lines are laid out. A log surface is exactly where someone is scrolled up reading, and
 * exactly where being yanked to the bottom loses their place. The way back is a strip
 * inside the frame, the counterpart to `TerminalPane`'s: there is no second new-lines
 * counter in the status rail, so the affordance is here or nowhere.
 */

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
// A value import since the dock queries its own listing: `s.blocks` is History's result
// and History owns the filter on it, so this surface asks for its own scope.
import * as api from "../lib/api";
import {
  filterLines,
  hiddenCount,
  sourcesPresent,
  MAX_LOG_LINES,
  NO_LOG_FILTER,
  type LogFilter,
  type LogLine,
  type LogSource,
} from "../lib/logfeed";
import { atLiveEnd, describeBehind } from "../lib/viewport";
import {
  describeError,
  inspectorVisible,
  useWorkspace,
  type BlockDiagnostics,
  type PaneProgressShown,
} from "../lib/store";
// The two describers for a program's own progress claim, already written and already
// asserting that no bar is drawn from it. A second pair here would be a second opinion
// about what `indeterminate` may be shown as.
import { progressLabel, progressTitle } from "./BlocksPanel";
import { PathLabel } from "./ReviewPanel";
import { Shortcut } from "./Shortcut";
import { FilterChip, SurfaceHeader } from "./Surface";

/**
 * The severities the control offers, in the order it offers them.
 *
 * The four `api.Severity` names and no others: this surface renders the parser's model
 * rather than redesigning it, so the vocabulary is whatever the parser produces. Listed
 * worst-first, which is the order somebody opening a log is looking in.
 */
const SEVERITIES: readonly api.Severity[] = ["error", "warning", "info", "hint"];

/**
 * How a source names itself in the filter.
 *
 * The source's own id, which is what the redesign pins — `thread`, `adapter`, `pty` — and
 * this is a reversal of what stood here. The chips read "Agent events", "Adapter
 * diagnostics" and "Shell lifecycle", on the argument that a chip is the one copy of its
 * meaning on screen without a pointer and `pty` names a mechanism rather than a thing a
 * reader has in mind.
 *
 * What that argument missed is where a reader looks next. The word in the chip has to be
 * the word on the rows it selects, and the rows below draw the source's id in the event
 * column — `PTY`, `ADAPTER` — because two of the three sources have no event kind to put
 * there. So the long labels named the filter in a vocabulary that appeared nowhere in the
 * list they filtered, and pressing one changed the rows without ever saying which of the
 * words on them it had matched. Three short chips also *is* the row in the mockup: three
 * prose labels take most of a header at any ordinary width, which is the fidelity half of
 * the same finding.
 *
 * The sentence each one used to carry is not lost — it is `SOURCE_HINT`, which is the
 * chip's `why` and its `title`. That is a second copy rather than the only one, and
 * `docs/INDICATION.md` §5's warning still applies to it: the id is doing the work, and
 * the sentence is there for the reader who hovers.
 */
const SOURCE_LABEL: Record<LogSource, string> = {
  thread: "thread",
  adapter: "adapter",
  pty: "pty",
};

/** What each source is, for the reader deciding whether it is the one they want. */
const SOURCE_HINT: Record<LogSource, string> = {
  thread:
    "Only the agent event stream, including the events Tervin recorded and could not read",
  adapter: "Only what an adapter reported about itself",
  pty: "Only panes starting and stopping",
};

/**
 * How long the text filter waits after a keystroke before it is applied.
 *
 * The 140ms `HistorySurface` waits before running its query, and one number rather than
 * two so the product's two filter rows do not feel different to type into. The cost
 * being avoided is different and no smaller: History would run a query per keystroke,
 * and this would lay out up to `MAX_LOG_LINES` rows per keystroke for a prefix nobody
 * meant to stop at. The field itself is never delayed — what waits is the list.
 *
 * Exported so the test that asserts the pause measures the wait this file actually takes
 * rather than a number copied out of it: tuning this is a legitimate change and it should
 * not turn a claim about behaviour red.
 */
export const TEXT_FILTER_WAIT_MS = 140;

/**
 * The column the event name sits in, in pixels.
 *
 * The redesign pins 128 and this is 146, which is a departure with a measurement behind
 * it. The name is drawn at `--text-chip` (10.5px) in `--font-meta`, the chrome's own
 * Geist Mono, whose advance is 600 of 1000 units per em — 6.3px a character — with
 * `.08em` of tracking after each one, so 7.14px a character. The two longest kinds the
 * runtime can send are `runtime.unclassified` and `permission.requested` at twenty
 * characters, which is 142.8px. At 128 the first of those clips, and it is the one row
 * this surface exists to show whole: an event Tervin recorded and could not read, ending
 * in an ellipsis, reads as an event Tervin could not even name.
 *
 * `--font-meta` and not `--font-mono` for the same reason `.label` gives: the terminal's
 * face is a user setting, and a fixed column may not hold text in a face Tervin does not
 * choose. The column still clips, because two of the three sources put something
 * unbounded here — a pane id, a runtime id — and what it *reserves* is the event
 * vocabulary rather than every subject that can appear. The whole line is on the row's
 * `title` either way.
 */
const EVENT_NAME_W = 146;

/**
 * The one inset every band inside the log frame is drawn at.
 *
 * `--sp-6` because the frame's lowest band is the diagnostics dock, whose rows are
 * `.list-row` and take `--sp-6` from the class. Everything above them was written at
 * `--sp-4` — the match strip, the progress strip and the log rows themselves — so a
 * timestamp began three pixels to the left of the path under it and the frame had two
 * left edges, which at 12px reads as a column that slipped rather than as two regions.
 *
 * The redesign draws all of it at 16 and this is 13. The three pixels are what the shared
 * row class costs: `.list-row`'s inset is nine components' and not this one's, and a frame
 * agreeing with itself at the rung below matters more here than agreeing with the mockup
 * and not with its own dock.
 */
const FRAME_INSET = "var(--sp-6)";

/** The tone a severity is drawn in, in the vocabulary the rest of the product uses. */
const SEVERITY_TONE: Record<api.Severity, string> = {
  error: "red",
  warning: "amber",
  info: "muted",
  hint: "muted",
};

export function DebugSurface() {
  const s = useWorkspace();
  const [filter, setFilter] = useState<LogFilter>(NO_LOG_FILTER);
  // What is in the field, which is not what is being filtered on until the typing stops.
  // Held apart from `filter` rather than debounced into the same value so the field
  // stays a field — a control that dropped a keystroke while it waited would be a worse
  // fault than the redraw it is avoiding.
  const [typed, setTyped] = useState("");
  const scroller = useRef<HTMLDivElement | null>(null);
  // Whether the view was at the live end when the last frame was laid out. A ref rather
  // than state because the decision is read during layout and a state write would be one
  // render late — by which point the new lines are already on screen and the answer is
  // about the wrong frame.
  const pinned = useRef(true);
  // How many lines arrived while the view was held above the end. Zero is the pinned
  // case, and the strip is absent at zero rather than reading `0 lines below`.
  const [behind, setBehind] = useState(0);
  /**
   * The value of `logAppended` at the last draw, so arrivals are counted against a clock.
   *
   * Not `kept.length`, which is what this used to be: the ring evicts as it appends, so
   * past `MAX_LOG_LINES` that number never moves again and both the re-pin and the count
   * below stopped happening — the newest lines landed under the viewport, silently, on
   * exactly the long sessions the surface exists for.
   */
  const drawnAppended = useRef(0);

  const lines = s.logLines;
  const kept = filterLines(lines, filter);
  const hidden = hiddenCount(lines, kept);
  const sources = sourcesPresent(lines);
  // Which sources are present rather than the array carrying them, because the array is
  // new on every render and the effect below is about the membership changing.
  const sourceKey = sources.join(" ");

  // The panes whose programs are stating a percentage right now. Sorted by pane id so
  // two panes reporting at once do not swap places between renders for no reason.
  // `flatMap` rather than a filter and a map, because a filter does not narrow the
  // optional away and the alternative is a cast asserting what the filter just checked.
  const stated = Object.values(s.panes)
    .sort((a, b) => a.id.localeCompare(b.id))
    .flatMap((pane) =>
      pane.progress === undefined
        ? []
        : [
            {
              id: pane.id,
              // What the program calls itself where it has said so, and otherwise what
              // the pane was opened as. Never the pane id: that is Tervin's key, not a
              // name anybody has seen.
              name: pane.oscTitle ?? pane.title,
              progress: pane.progress,
            },
          ],
    );

  useEffect(() => {
    const handle = setTimeout(() => {
      // Compared before it is written so a pause with nothing typed in it — the mount,
      // and every keystroke that was undone before the wait elapsed — is not a filter
      // change, which is what the reset below keys on.
      setFilter((current) => (current.text === typed ? current : { ...current, text: typed }));
    }, TEXT_FILTER_WAIT_MS);
    return () => clearTimeout(handle);
  }, [typed]);

  // A selection whose source has stopped appearing in the feed is dropped, which is
  // `HistorySurface`'s rule for a host that leaves its list and is load-bearing here for
  // a reason that rule does not have: the ring evicts its oldest line, so the last
  // `pty` line can age out from under a `pty` filter — and below two sources the chips
  // are not drawn at all, which would leave every remaining line hidden by a filter with
  // nothing on screen to turn off.
  useEffect(() => {
    setFilter((current) =>
      current.source && !sourceKey.split(" ").includes(current.source)
        ? { ...current, source: null }
        : current,
    );
  }, [sourceKey]);

  // Before the browser paints, so the reading of "was it at the bottom" is taken from
  // the frame the user was actually looking at rather than from the one that already has
  // the new lines in it.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // How many lines arrived since the last draw, and which of those this filter shows.
    // The arrivals are the tail of the ring: `appendLogLine` puts each new line at the
    // end, so the newest `since` entries are them — bounded by the array because a burst
    // larger than the ring evicted some of its own arrivals, and a line that no longer
    // exists is not one there is a way back to.
    const since = s.logAppended - drawnAppended.current;
    drawnAppended.current = s.logAppended;
    const arrived =
      since <= 0 ? 0 : filterLines(lines.slice(Math.max(0, lines.length - since)), filter).length;
    if (pinned.current) {
      el.scrollTop = el.scrollHeight;
      setBehind(0);
    } else if (arrived > 0) {
      setBehind((count) => count + arrived);
    }
    // `kept.length` stays a dependency for the case the clock cannot see: changing a
    // filter replaces the list without appending anything, and a reader at the live end
    // has to stay there. It contributes nothing to `arrived`, which `since` decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.logAppended, kept.length]);

  // A filter change replaces the list rather than extending it, so the arrival count
  // from the effect above would be counting a different set of lines. Reset, and let the
  // next arrival start from where the reader now is.
  useEffect(() => {
    setBehind(0);
  }, [filter.severity, filter.source, filter.text]);

  function onScroll(): void {
    const el = scroller.current;
    if (!el) return;
    pinned.current = atLiveEnd(el.scrollTop, el.scrollHeight, el.clientHeight);
    if (pinned.current) setBehind(0);
  }

  function jumpToBottom(): void {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    pinned.current = true;
    setBehind(0);
  }

  return (
    <div
      className="col grow"
      data-testid="debug-surface"
      style={{ minWidth: 0, minHeight: 0, gap: "var(--sp-5)" }}
    >
      {/* The header and the chips share a row, aligned on their bottom edges, which is
          the redesign's arrangement: the chips act on the region below and belong beside
          the title rather than on a band of their own. It wraps, because at a narrow
          window a row that did not would push the chips off the end and leave a filter
          nobody can see is on. */}
      <div
        className="row"
        style={{ flex: "none", alignItems: "flex-end", gap: "var(--sp-4)", flexWrap: "wrap" }}
      >
        <div className="grow" style={{ minWidth: 0 }}>
          {/* The bound is *in* the sentence, because it is the one number a reader needs
              to trust what is missing: past it the oldest line is gone from this list and
              still on disk. `MAX_LOG_LINES` rather than a literal, so a sentence naming a
              different bound from the ring's is not a thing this file can write. */}
          <SurfaceHeader
            kicker="debug"
            title="Live event feed"
            line={
              `The last ${MAX_LOG_LINES.toLocaleString()} lines this window has seen, ` +
              `held in memory — the events themselves are on disk.`
            }
          />
        </div>
        {/* Nothing has been recorded, so every setting of every chip shows the same
            nothing — which is the rule the source chips already follow one level down,
            applied to the row as a whole. The sentence in the frame below is what this
            state has to say, and a filter over it is a control that cannot change it. */}
        {lines.length > 0 && (
          <Chips
            filter={filter}
            onChange={setFilter}
            typed={typed}
            onType={setTyped}
            sources={sources}
          />
        )}
      </div>

      <div
        className="col grow"
        data-testid="debug-log"
        style={{
          minWidth: 0,
          minHeight: 0,
          // A hairline frame on the page ground, which is what this region is now: the
          // internal rule weight, because the frame divides the feed from the surface
          // rather than outlining a control.
          border: "1px solid var(--tervin-hairline)",
          borderRadius: "var(--radius-panel)",
          overflow: "hidden",
        }}
      >
        {/* The feed's own half of the frame, and the box the jump-to-bottom strip is
            positioned against.
            `position: relative` was on the frame itself while the dock was a separate
            panel below it. The dock is inside the frame now — one bordered region with a
            rule across it, which is the redesign's arrangement and the reason this
            wrapper exists: `bottom: 0` of the frame is the bottom of the *dock*, so the
            strip would have covered a diagnostic instead of the last line it is about. */}
        <div className="col grow" style={{ position: "relative", minHeight: 0, minWidth: 0 }}>
          {lines.length > 0 && (
            <MatchStrip typed={typed} onType={setTyped} shown={kept.length} hidden={hidden} />
          )}

          {stated.length > 0 && <StatedProgress panes={stated} />}

          {/* One scroll container per frame, which is the rule the terminal well already
              follows: two nested scrollers is how a wheel event ends up moving the wrong
              thing. */}
          <div
            ref={scroller}
            className="grow"
            data-testid="debug-lines"
            onScroll={onScroll}
            style={{
              overflow: "auto",
              minHeight: 0,
              padding: "var(--sp-3) 0",
            }}
          >
            {lines.length === 0 ? (
              <div className="empty">
                <div className="empty-lead">No log lines yet.</div>
                {/* The route, and not the inventory. That a pane exiting writes a line
                    too is true and is not a thing anybody can act on: it happens whether
                    or not this sentence says so, and the chord is the one action here. */}
                <div className="empty-way">
                  <Shortcut action="thread.new" otherwise="New Thread in the command palette" />{" "}
                  starts a Thread whose events are recorded here.
                </div>
              </div>
            ) : kept.length === 0 ? (
              // A different fact from the one above, and it owes a different sentence: the
              // feed has lines and this filter matched none of them. Naming what is
              // matched is what makes the miss readable.
              <div className="empty" data-testid="debug-no-match">
                <div className="empty-lead">No line matches this filter.</div>
                <div className="empty-way">
                  Severity and source match exactly; the text matches anywhere in the line.
                </div>
              </div>
            ) : (
              kept.map((line, at) => <Line key={`${line.at}-${at}`} line={line} />)
            )}
          </div>

          {behind > 0 && (
            <div
              className="row"
              // Over the last line rather than taking a row from it, which is where
              // `TerminalPane`'s counterpart sits and for the same reason: the thing being
              // read is the log, and a bar that pushed it up would move what is being read
              // every time a line arrived. It paints the panel colour because it covers
              // rows: a transparent strip over text is two strings in the same pixels.
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                zIndex: 6,
                gap: "var(--sp-3)",
                padding: `var(--sp-2) ${FRAME_INSET}`,
                alignItems: "center",
                justifyContent: "flex-end",
                background: "var(--tervin-panel)",
                borderTop: "1px solid var(--tervin-hairline)",
              }}
            >
              <span className="meta tabular" data-testid="debug-behind">
                {describeBehind(behind)}
              </span>
              <button
                className="btn"
                onClick={jumpToBottom}
                aria-label={`Jump to bottom, ${describeBehind(behind)}`}
              >
                Jump to bottom
              </button>
            </div>
          )}
        </div>

        {/* The dock, inside the frame and under a rule.
            It was a panel of its own below the feed, separated by the surface's own gap —
            two bordered regions where the redesign draws one, with the dock's band
            floating on the page ground with no edge above it at all. `.diagnostics-dock`
            declares no border, and the note at that rule says why: it was written for the
            arrangement where the well drew the boundary. Here the rule is this call
            site's, because it is this call site that put the two bands together. */}
        <DiagnosticsDock />
      </div>
    </div>
  );
}

/**
 * The filter chips: All, then a severity, then a source that has spoken.
 *
 * `FilterChip` rather than a control of this file's own, because the redesign gives
 * every surface one chip and this row is the same row the Ledger draws. Each chip
 * carries `aria-pressed`, so the fill is reinforcement rather than the only copy of
 * which one is on.
 *
 * **`All` is a real setting rather than a label.** It is pressed exactly when nothing is
 * being excluded — no severity, no source, and an empty match field — and pressing it
 * clears all three. Without it the only way back from a chip is to remember which one
 * you pressed and press it again, and the match field is the half of that a reader can
 * forget: a row of unpressed chips over a filtered list is the surface hiding lines and
 * showing nothing that says so.
 */
function Chips({
  filter,
  onChange,
  typed,
  onType,
  sources,
}: {
  filter: LogFilter;
  onChange: (filter: LogFilter) => void;
  typed: string;
  onType: (text: string) => void;
  sources: LogSource[];
}) {
  const nothingExcluded = filter.severity === null && filter.source === null && typed === "";
  return (
    <div
      className="row"
      data-testid="debug-filters"
      style={{ flex: "none", gap: "var(--sp-2)", flexWrap: "wrap", alignItems: "center" }}
    >
      <FilterChip
        label="All"
        selected={nothingExcluded}
        why="Every line, whatever its severity and wherever it came from. Clears the match field with them."
        onSelect={() => {
          onChange(NO_LOG_FILTER);
          onType("");
        }}
      />
      {SEVERITIES.map((severity) => (
        <FilterChip
          key={severity}
          label={severity}
          selected={filter.severity === severity}
          why={
            `Only ${severity} lines. Severity is matched exactly rather than as a ` +
            `floor, so this hides the other three.`
          }
          onSelect={() =>
            onChange({ ...filter, severity: filter.severity === severity ? null : severity })
          }
        />
      ))}

      {/* Below two sources there is nothing to choose between, and the chips are the
          sources that have actually produced a line — a source offered at zero is the
          app claiming to read something it is not. */}
      {sources.length > 1 &&
        sources.map((source) => (
          <FilterChip
            key={source}
            label={SOURCE_LABEL[source]}
            selected={filter.source === source}
            why={`${SOURCE_HINT[source]}. Only sources that have produced a line are offered.`}
            onSelect={() =>
              onChange({ ...filter, source: filter.source === source ? null : source })
            }
          />
        ))}
    </div>
  );
}

/**
 * The strip along the top of the frame: what to match on, and what the filters left out.
 *
 * The count is here rather than beside the chips because it is a statement about the
 * list under it, and it moves as that list does. Both numbers come from one pass, and
 * the second half is absent when nothing was excluded: `0 hidden by filter` is a
 * sentence about a filter that is not doing anything. Tabular because both move while
 * this strip is on screen.
 */
function MatchStrip({
  typed,
  onType,
  shown,
  hidden,
}: {
  typed: string;
  onType: (text: string) => void;
  shown: number;
  hidden: number;
}) {
  return (
    <div
      className="row"
      style={{
        flex: "none",
        gap: "var(--sp-3)",
        padding: `var(--sp-2) ${FRAME_INSET}`,
        alignItems: "center",
        borderBottom: "1px solid var(--tervin-hairline)",
      }}
    >
      {/* A word rather than a placeholder: a placeholder is the label and the value in
          the same pixels, and it is gone at exactly the moment somebody would want to
          check what they are matching against. */}
      <span className="meta" style={{ flex: "none" }} aria-hidden="true">
        Match
      </span>
      <input
        value={typed}
        onChange={(e) => onType(e.target.value)}
        aria-label="Match text"
        spellCheck={false}
        autoComplete="off"
        style={{
          height: "var(--h-22)",
          fontSize: "var(--text-meta)",
          minWidth: 0,
          flex: "0 1 220px",
          padding: "0 var(--sp-3)",
        }}
      />
      <span className="meta tabular truncate grow" data-testid="debug-counts">
        {shown} {shown === 1 ? "line" : "lines"}
        {hidden > 0 ? ` · ${hidden} hidden by filter` : ""}
      </span>
    </div>
  );
}

/**
 * What OSC 9;4 said, for the programs still saying it.
 *
 * **A number and never a bar.** This is the product's progress rule at its hardest case:
 * the program stated a percentage, so unlike a task count there *is* a denominator — and
 * it is the program's, about work Tervin did not measure and cannot check. Drawing a
 * filled track would turn somebody else's claim into Tervin's own picture of it, which
 * is the difference between reporting and asserting. `progressLabel` and `progressTitle`
 * are the pair `BlocksPanel` already draws it with, so the two places a percentage
 * appears say the same thing in the same words.
 *
 * Above the feed rather than in it, and the reason is what the store holds: a pane's
 * progress is removed when the program clears it, when the pane exits, and when this
 * window loses the supervisor holding it. A line in a scrollback is a record of a moment
 * and this is a claim that is either standing or gone, so it is drawn where it can
 * disappear without leaving a hole in a history.
 */
function StatedProgress({
  panes,
}: {
  panes: { id: string; name: string; progress: PaneProgressShown }[];
}) {
  return (
    <div
      data-testid="debug-progress"
      style={{
        flex: "none",
        padding: `var(--sp-2) ${FRAME_INSET}`,
        borderBottom: "1px solid var(--tervin-hairline)",
      }}
    >
      {panes.map((pane) => (
        <div
          key={pane.id}
          className="row"
          data-testid="debug-progress-row"
          // The log row's gap, because this strip's first two cells are the log row's
          // first two cells: the event name in its column, and a subject beside it.
          style={{ gap: "var(--sp-5)", alignItems: "baseline", fontSize: "var(--text-secondary)" }}
        >
          <EventName name="osc.progress" tone="muted" />
          <span className="mono truncate" style={{ flex: "0 1 auto", color: "var(--tervin-ink-2)" }}>
            {pane.name}
          </span>
          <span className="mono tabular" style={{ flex: "none" }} title={progressTitle(pane.progress)}>
            {progressLabel(pane.progress)}
          </span>
          {/* Whose number it is, and the one thing Tervin will not do with it. Both
              halves are the claim rather than an explanation of it: a percentage with no
              owner named reads as a measurement Tervin took. */}
          <span className="meta grow truncate">
            the program&rsquo;s own number; Tervin draws no bar from it
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The event name, in the one column on this surface that is a fixed width.
 *
 * The tone is the severity's and it is never the only copy of it: `Line` draws the
 * severity as a word beside this whenever it is not `info`, which is `logfeed`'s own
 * default for "this was recorded and nothing about it says it is a problem". So the
 * unmarked row is the one with nothing to mark, and every state that is not that one has
 * a word — which is `docs/DESIGN.md`'s rule that colour reinforces a state and never
 * carries it.
 */
function EventName({ name, tone }: { name: string; tone: string }) {
  return (
    <span
      data-testid="debug-event"
      className={tone === "muted" ? undefined : `tone-${tone}`}
      style={{
        flex: `0 0 ${EVENT_NAME_W}px`,
        fontFamily: "var(--font-meta)",
        fontSize: "var(--text-chip)",
        letterSpacing: "0.08em",
        textTransform: "uppercase",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        color: tone === "muted" ? "var(--tervin-muted)" : undefined,
      }}
    >
      {name}
    </span>
  );
}

/**
 * One line: when, what happened, and what Tervin made of it.
 *
 * The timestamp is the source's own, cut to its time of day — the date is the same for
 * every line in a window's life, and repeating it down the left edge would push the
 * sentence right for no information. The whole line, timestamp and all, is on the row's
 * `title`, which is where an event name the column clipped has to be readable in full.
 *
 * `raw kept` is drawn where the source stashed a payload, and it is the visible half of
 * the honesty rule this surface is here for. `runtime.unclassified` means Tervin
 * recorded an event it could not read and kept the body rather than guessing at it; the
 * feed used to show the summary and say nothing about the body, which reads exactly like
 * a runtime that dropped it. What it is not is a control: opening one is the Bridge's,
 * and a link here would be a second viewer.
 */
function Line({ line }: { line: LogLine }) {
  const { name, message } = nameAndMessage(line);
  const tone = SEVERITY_TONE[line.severity] ?? "muted";
  return (
    <div
      className="row"
      data-testid="debug-row"
      title={`${line.at} · ${line.source} · ${line.text}`}
      style={{
        // 12px between the three cells, which is the redesign's gap and wide enough that
        // a timestamp and an uppercase event name read as two columns rather than as one
        // run of small type. It was 8, and at 10.5px tracked the name sat close enough to
        // the clock to be read as part of it.
        gap: "var(--sp-5)",
        alignItems: "baseline",
        padding: `var(--sp-0) ${FRAME_INSET}`,
        fontSize: "var(--text-secondary)",
        // 1.55, which is this frame's own reading measure rather than a terminal's. The
        // grid a shell draws into is 1.0 by definition — a row is a cell — and this is
        // Tervin's own prose about what happened, wrapped across lines, so it takes the
        // looser leading a paragraph needs to be readable at 12px.
        lineHeight: 1.55,
      }}
    >
      <span className="mono tabular" style={{ flex: "none", color: "var(--tervin-dim)" }}>
        {timeOf(line.at)}
      </span>
      <EventName name={name} tone={tone} />
      {/* `info` is the unmarked case and draws no word, for the reason at `EventName`. */}
      {line.severity !== "info" && (
        <span className="meta" data-testid="debug-severity" style={{ flex: "none" }}>
          {line.severity}
        </span>
      )}
      {/* `overflow-wrap: anywhere` rather than a truncation: a line here is a sentence
          about what happened and the half that says what went wrong is at the end. */}
      <span
        className="grow mono"
        data-testid="debug-message"
        style={{ minWidth: 0, overflowWrap: "anywhere", color: "var(--tervin-ink-2)" }}
      >
        {message}
      </span>
      {line.raw !== null && (
        <span
          className="meta dim"
          style={{ flex: "none" }}
          // What was kept, and that nothing here opens it. Where it is kept — the event
          // store on disk — is a fact about the mechanism, and the Bridge tab is the
          // thing that reads one back.
          title="Tervin kept this event's body rather than guessing at it; nothing on this surface opens one."
        >
          raw kept
        </span>
      )}
    </div>
  );
}

/**
 * A line's event name and the rest of the sentence.
 *
 * **Only one of the three sources carries an event kind.** `logfeed` documents all four
 * of its constructors as writing `subject: what happened`, and for a thread event that
 * subject is the kind the runtime sent — `runtime.unclassified`, `command.started` — cut
 * off the front here at the first `": "`. A kind never contains one, so the first is the
 * right one, and a line with no separator is all name and no message: `lineFromEvent`
 * writes the bare kind when an event carries no summary, and that is the only way a line
 * arrives without one.
 *
 * The other two name their *subject* there, and a subject is not a kind. `lineFromPaneExit`
 * writes the window's own pane id — a UUID, which is Tervin's key and not a name a reader
 * has ever seen — and `linesFromDiagnostics` writes the runtime id. Putting either in a
 * fixed 146px column would be a clipped identifier standing where the event's name goes,
 * so those lines take the source's own name and keep their subject at the head of the
 * sentence, where it is read in full. What is lost is the distinction between a pane that
 * exited and a pane whose supervisor went, and that is in the message rather than
 * inferred here: the two differ by their severity as well, and reading a name out of a
 * severity is exactly the guess the honesty rule refuses.
 */
function nameAndMessage(line: LogLine): { name: string; message: string } {
  if (line.source !== "thread") return { name: line.source, message: line.text };
  const at = line.text.indexOf(": ");
  return at < 0
    ? { name: line.text, message: "" }
    : { name: line.text.slice(0, at), message: line.text.slice(at + 2) };
}

/**
 * The time of day out of an RFC 3339 timestamp, or the whole string when it is not one.
 *
 * Cut rather than parsed and reformatted. `Date` would apply the machine's locale and
 * time zone to a timestamp the host generated, so two lines from two sources could be
 * shifted relative to each other by a formatting decision rather than by when they
 * happened — and a string this build cannot read is shown as it arrived instead of as
 * `Invalid Date`.
 */
function timeOf(at: string): string {
  const found = /T(\d{2}:\d{2}:\d{2})/.exec(at);
  return found ? found[1]! : at;
}

/* ------------------------------------------------------ the diagnostics dock */

/**
 * How each severity counts itself in a group header.
 *
 * `info` takes no plural, and that is the model's doing rather than a typo: `parse.rs`
 * maps a compiler's `note` *and* everything `severity_from` cannot name onto `Info`, so
 * it is a class rather than a countable thing. Renaming it to "notes" on screen would be
 * this dock redesigning a vocabulary it renders — and `hint` is here because
 * `api.Severity` has four members, not because the parser can emit one.
 */
const SEVERITY_COUNT_WORD: Record<api.Severity, { one: string; many: string }> = {
  error: { one: "error", many: "errors" },
  warning: { one: "warning", many: "warnings" },
  info: { one: "info", many: "info" },
  hint: { one: "hint", many: "hints" },
};

/**
 * How many ports the strip names before it stops and counts the rest.
 *
 * The strip is one line beside a scope sentence, and eight five-digit numbers with their
 * separators is about as much as it holds at 11.5px before the sentence starts giving
 * way. Nothing is unreachable past it: the Block that printed a port is in History with
 * its whole output.
 */
const LISTED_PORTS = 8;

/**
 * How many recent commands the dock's own query asks for.
 *
 * 200, which is `blockFilter`'s own default and what the app has been reading since the
 * listing existed — chosen to match rather than argued for afresh, because a dock reading
 * a wider window than History does would report a diagnostic from a command History does
 * not show. The number is not what costs anything: the walk it feeds is bounded again by
 * `MAX_DIAGNOSTIC_BLOCKS`, and only the Blocks whose counts are above zero are read back.
 */
const DOCK_BLOCKS = 200;

/** One diagnostic as the dock draws it: the parser's row, and where it came from. */
interface DockRow {
  /** Stable across a render: the Block it came from and its place in that Block. */
  key: string;
  block: BlockDiagnostics;
  diagnostic: api.ParsedDiagnostic;
  /**
   * Whether the parser observed this row's path on disk.
   *
   * The only thing that buys a route. False covers three different situations — checked
   * and absent, past the parser's 200-check-per-Block bound, and no path at all — and
   * none of them is a claim that the file is missing. So the row without a route says
   * Tervin has not seen the path on disk, which is true in all three.
   */
  onDisk: boolean;
}

/** Every diagnostic the window has read back, newest Block first. */
function dockRows(
  blocks: api.BlockSummary[],
  read: Record<string, BlockDiagnostics>,
): DockRow[] {
  const out: DockRow[] = [];
  for (const summary of blocks) {
    const block = read[summary.id];
    if (!block) continue;
    block.diagnostics.forEach((diagnostic, at) => {
      out.push({
        key: `${block.blockId}-${at}`,
        block,
        diagnostic,
        onDisk: diagnostic.path !== null && block.onDisk.includes(diagnostic.path),
      });
    });
  }
  return out;
}

/**
 * Where a severity sorts, worst first.
 *
 * A severity this build has no word for ranks after the four it does rather than being
 * dropped: these rows come out of a database that outlives one build's vocabulary, and
 * dropping what cannot be classified is what makes a timeline quietly incomplete.
 */
function severityRank(severity: api.Severity): number {
  const at = SEVERITIES.indexOf(severity);
  return at < 0 ? SEVERITIES.length : at;
}

/** The severities actually present, worst first, each with its rows. */
function dockGroups(rows: DockRow[]): { severity: api.Severity; rows: DockRow[] }[] {
  const present = [...new Set(rows.map((r) => r.diagnostic.severity))].sort(
    (a, b) => severityRank(a) - severityRank(b),
  );
  return present.map((severity) => ({
    severity,
    rows: rows.filter((r) => r.diagnostic.severity === severity),
  }));
}

/**
 * The dock: what the listed commands' output parsed into.
 *
 * **It renders a model it does not get to redesign.** Every severity, message, path,
 * line, column and source here was produced by `block-engine`'s parser when the command
 * finished, and is copied across unchanged. Counting the rows a second time or deciding
 * afresh what an error is would be a second opinion about a Block that already carries
 * an answer.
 *
 * **What buys a route, and what does not.** A path crosses to Review only where the
 * parser *observed* it on disk, and that row says `opens in Review`. Everything else — a
 * path it checked and did not find, a path past its 200-check bound, a diagnostic with
 * no path — is drawn at half strength with the word for which of those it is, and the
 * control the browser itself refuses to fire. The path stays on screen either way: it is
 * the only thing on the row that says where the error is. Two absences go with that and
 * neither is silent:
 *
 * - **Review opens a file, not a line.** A stack frame that opens the file *at* the line
 *   is what the brief asks for; Review is a diff surface and selects a file. The line and
 *   column are on the row because the parser reported them, and the route's own title
 *   says what it will and will not do.
 * - **A port is a number this command printed, and nothing more.** The brief asks for the
 *   port to name the process holding it. Tervin does not ask the system what is listening,
 *   so the strip says the numbers were read out of the output rather than implying they
 *   are live.
 *
 * **The selection drives the inspector rather than a panel of its own.** Selecting a row
 * moves the inspector's subject to the Thread whose Block produced it, through
 * `activeThreadId` — the field `inspectorSubjectId` already reads. It does that only
 * while the inspector is drawn: `activeThreadId` is also what the Agents and Plan
 * surfaces select by, and moving it from a dock the user cannot see the effect of would
 * be a click changing something somewhere else. A Block with no Thread, or one whose
 * Thread this window no longer holds, moves nothing and the row says which command it
 * came from instead.
 */
function DiagnosticsDock() {
  const s = useWorkspace();
  // The row the reader last pressed, by `DockRow.key`. Local, because it is about one
  // visit to this surface — what it *drives* is in the store, and that is the field the
  // inspector was already reading.
  const [selected, setSelected] = useState<string | null>(null);
  // Which group is open. `undefined` is "nothing has been pressed", which is what lets
  // the default stay derived: the highest severity present, recomputed as commands
  // finish, rather than written down at mount and wrong by the next build.
  const [opened, setOpened] = useState<api.Severity | null | undefined>(undefined);
  // Whether a read is in flight, so an empty dock can tell "still asking" from "asked
  // and got nothing back". The store's own read is deliberately silent about failure;
  // this is where that silence stops being invisible.
  const [reading, setReading] = useState(false);
  /**
   * The commands this dock is about, from its own query.
   *
   * **Deliberately not `s.blocks`.** That array is one shared query result and
   * `HistorySurface` is its only filter writer — `block://finished` calls `refreshBlocks()`
   * with no argument, which reuses whatever filter History last set. So a reader who
   * ticked "Bookmarked" over there and came here would watch a build fail in the feed
   * while this dock said no command reported an error, with no list on screen and no
   * filter control to reconcile the sentence against. The dock's empty state promises
   * that a finished command's output appears here, and it can only keep that promise
   * against a scope it owns.
   */
  const [blocks, setBlocks] = useState<api.BlockSummary[]>([]);
  /** Why the dock's own query failed, so an unanswered read is not drawn as a clean run. */
  const [queryProblem, setQueryProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const read = () => {
      void api
        .blocksQuery({ limit: DOCK_BLOCKS })
        .then((rows) => {
          if (!live) return;
          setBlocks(rows);
          setQueryProblem(null);
        })
        .catch((e) => {
          // In the dock rather than on the notice rail, for the reason the store gives
          // about `readBlockDiagnostics`: this runs on opening a surface rather than on a
          // control being pressed. What it may not do is leave the empty state below
          // claiming nothing reported anything, which is a fact this read never learned.
          if (live) setQueryProblem(describeError(e));
        });
    };
    read();
    // The same event the store's own listing refreshes on. Subscribed here rather than
    // derived from `s.blocks` changing: that array moves for History's reasons as well as
    // for this one, and a dock that re-queried when a filter over there changed would be
    // reading the shared list again by another route.
    const off = api.on("block://finished", read);
    return () => {
      live = false;
      void off.then((stop) => stop());
    };
  }, []);

  // The Blocks in the listing that reported something, as one string: the read below is
  // about that set changing, and the array is new on every render.
  const reporting = blocks.filter((b) => b.error_count + b.warning_count > 0);
  const reportKey = reporting.map((b) => b.id).join(" ");

  useEffect(() => {
    let live = true;
    setReading(true);
    // Through `getState` rather than the hook's copy, so the effect depends on the set of
    // Blocks and not on the identity of a bound action. The summaries go in explicitly:
    // the cache it fills is keyed by Block id and a Block is finished, so sharing the
    // cache is right — it is the *scope* that has to be this dock's.
    void useWorkspace
      .getState()
      .readBlockDiagnostics(reporting)
      .finally(() => {
        if (live) setReading(false);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportKey]);

  const rows = dockRows(blocks, s.blockDiagnostics);
  const groups = dockGroups(rows);
  const open = opened === undefined ? (groups[0]?.severity ?? null) : opened;
  const read = reporting.filter((b) => b.id in s.blockDiagnostics).length;

  // Ports come off the summaries, which already carry them, so this costs no round trip
  // and is not limited to the Blocks whose bodies were read — a command that printed a
  // port and reported nothing wrong is exactly the one somebody is looking for.
  const ports = [...new Set(blocks.flatMap((b) => b.ports))].sort((a, b) => a - b);

  /** What a row's press does: mark it, and move the inspector's subject if it has one. */
  function select(row: DockRow): void {
    setSelected(row.key);
    if (!inspectorVisible(s)) return;
    if (row.block.threadId === null || !s.threads[row.block.threadId]) return;
    s.setActiveThread(row.block.threadId);
  }

  /** What a path's press does: select, then cross to Review with that file showing. */
  function openInReview(row: DockRow, path: string): void {
    select(row);
    s.setReviewFile(path);
    s.setSurface("review");
  }

  return (
    <div
      className="diagnostics-dock"
      data-testid="diagnostics-dock"
      // The boundary between the feed and the dock, which is one region's internal rule
      // rather than a second frame. Inline because `.diagnostics-dock` is the geometry
      // both of this dock's arrangements share and the edge is only this one's: Review
      // draws the same height between two unbordered regions.
      style={{ borderTop: "1px solid var(--tervin-hairline)" }}
    >
      {/* One strip rather than a header and a footer. The dock is 172px — four
          `.list-row`s and part of a fifth — and a band at each end would leave under
          three rows of the thing the band is about. */}
      <div
        className="row"
        style={{
          flex: "none",
          gap: "var(--sp-3)",
          padding: "var(--sp-1) var(--sp-6)",
          alignItems: "baseline",
          borderBottom: "1px solid var(--tervin-hairline)",
        }}
      >
        <span className="label" style={{ flex: "none" }}>
          Diagnostics
        </span>
        {/* How the rows below are arranged, said rather than left to be worked out — the
            second half of the redesign's own kicker for this band, which reads
            "diagnostics dock · grouped by run".

            **By severity, because that is what this dock does.** Grouping by run is the
            reference build's and it is not what is drawn here: the rows are collapsed
            under the severity they carry, worst first, and the command each came from is
            on the row's `title`. Writing "grouped by run" over a list grouped by severity
            would be a caption describing a different dock. Drawn only when there are
            groups to describe, for the reason the scope beside it is: a description of an
            arrangement nobody can see is a second sentence competing with the empty
            state. */}
        {rows.length > 0 && (
          <span className="meta dim" style={{ flex: "none" }}>
            grouped by severity
          </span>
        )}
        {/* Absent rather than empty when nothing reported anything: the sentence the
            dock owes that state is the empty state below, and saying it twice on one
            band is one of them being read as a second fact. */}
        {reporting.length > 0 && (
          <span className="meta truncate grow" data-testid="diagnostics-scope">
            {describeScope(read, reporting.length)}
          </span>
        )}
        {ports.length > 0 && (
          <span
            className="meta truncate tabular"
            data-testid="diagnostics-ports"
            style={{ flex: "0 1 auto" }}
            // The whole claim, because the number on its own invites the one Tervin
            // cannot make. Nothing here asks the system what is listening.
            title={
              `Ports these commands printed, read out of their output. Tervin has not ` +
              `asked the system what is listening on them now.`
            }
          >
            {ports.length > LISTED_PORTS
              ? `ports ${ports.slice(0, LISTED_PORTS).join(" · ")} · ${ports.length - LISTED_PORTS} more`
              : `ports ${ports.join(" · ")}`}
          </span>
        )}
      </div>

      <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
        {rows.length > 0 ? (
          groups.map((group) => (
            <Fragment key={group.severity}>
              <GroupHeader
                severity={group.severity}
                count={group.rows.length}
                open={open === group.severity}
                onToggle={() => setOpened(open === group.severity ? null : group.severity)}
              />
              {open === group.severity &&
                group.rows.map((row) => (
                  <DiagnosticLine
                    key={row.key}
                    row={row}
                    selected={selected === row.key}
                    onSelect={() => select(row)}
                    onOpen={(path) => openInReview(row, path)}
                  />
                ))}
            </Fragment>
          ))
        ) : reading && reporting.length > 0 ? (
          // Reading. Not an empty state — there is no next action to describe, and a
          // sentence offering one would be withdrawn a moment later. Asked before the
          // failure below, because "still asking" and "asked and got nothing" are the
          // two states that would otherwise be drawn the same.
          <div className="meta" style={{ padding: "var(--sp-3) var(--sp-6)" }}>
            Reading {reporting.length} {reporting.length === 1 ? "command" : "commands"}…
          </div>
        ) : queryProblem !== null ? (
          // The dock asked for the commands and was not answered, so it knows nothing
          // about what any of them reported. Saying that is the difference between a gap
          // and the sentence below, which is a claim about every one of them.
          <div className="empty" data-testid="diagnostics-query-problem">
            <div className="empty-lead">
              Tervin could not read the recent commands, so it cannot say what any of them
              reported.
            </div>
            <div className="empty-way">{queryProblem}</div>
          </div>
        ) : reporting.length > 0 && read === 0 ? (
          // The counterpart to the store's silent catch: the summaries say these
          // commands reported something and not one body came back. Saying so is the
          // difference between a gap and a dock that looks like it works. Keyed on how
          // many Blocks were *read* rather than on how many rows came out of them, so a
          // Block that answered with nothing is not reported as a failure to answer.
          <div className="empty">
            <div className="empty-lead">
              {reporting.length} {reporting.length === 1 ? "command" : "commands"} in this
              list reported an error or a warning and Tervin could not read{" "}
              {reporting.length === 1 ? "it" : "them"} back.
            </div>
            <div className="empty-way">Leaving this surface and returning asks again.</div>
          </div>
        ) : (
          <div className="empty">
            <div className="empty-lead">
              No command in this list reported an error or a warning.
            </div>
            <div className="empty-way">
              <Shortcut action="surface.terminal" otherwise="Terminal in the command palette" />{" "}
              is where a command runs; what its output names appears here.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * What the dock read, and what it left.
 *
 * The second half is drawn only when there is one, because `read from 3 of 3 commands` is
 * a sentence about a bound that did nothing. `MAX_DIAGNOSTIC_BLOCKS` is what puts the cut
 * there, and a cut nobody can see is the same failure as a filter that drops lines
 * silently — which is the rule the feed one zone up already follows.
 */
function describeScope(read: number, reporting: number): string {
  const commands = read === 1 ? "command" : "commands";
  return read < reporting
    ? `read from ${read} of ${reporting} ${commands} that reported one`
    : `read from ${read} ${commands}`;
}

/**
 * One severity's header: its count, its word, and whether its rows are showing.
 *
 * A `.list-row` at the meta rung rather than a `.label`, because the count is data and
 * the row is a control. The triangle sits in the 10px column `FileExplorer` reserves for
 * the same pair of glyphs and for the same reason: neither bundled face has ▾ or ▸, so
 * the fallback's advance must not be allowed to move the word beside it.
 */
function GroupHeader({
  severity,
  count,
  open,
  onToggle,
}: {
  severity: api.Severity;
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  // The `??`s here and on the tone below are not dead: `api.Severity` is a closed union
  // to TypeScript and an open one to a database written by an older build, and this is
  // the same case `severityRank` handles — a word Tervin does not know is drawn as
  // itself rather than as `undefined`, and the row is grouped rather than dropped.
  const word = SEVERITY_COUNT_WORD[severity] ?? { one: severity, many: severity };
  return (
    <button
      className="list-row"
      aria-expanded={open}
      onClick={onToggle}
      title={
        open
          ? `Hide the ${count === 1 ? word.one : word.many}`
          : `Show the ${count === 1 ? word.one : word.many}`
      }
      style={{
        // Tighter than a diagnostic row: this is a heading over rows rather than one of
        // them, and at 172px a header spending a full row's height costs a quarter of
        // the band.
        padding: "var(--sp-2) var(--sp-6)",
        gap: "var(--sp-2)",
      }}
    >
      <span className="dim tabular" style={{ width: 10, flex: "none" }} aria-hidden="true">
        {open ? "▾" : "▸"}
      </span>
      <span className={`dot dot-${SEVERITY_TONE[severity] ?? "muted"}`} aria-hidden="true" />
      <span className="tabular">
        {count} {count === 1 ? word.one : word.many}
      </span>
    </button>
  );
}

/**
 * The word a row carries for what its path resolves to.
 *
 * Three answers and not two, because "the parser saw it on disk" and "the parser did not"
 * do not cover the row with no path at all: a diagnostic from a macro expansion has
 * nowhere to send you and also nowhere it *is*. Collapsing the third into the second
 * would have the row claim a location it never reported.
 */
const ROUTE_WORD = {
  opens: "opens in Review",
  dead: "no route",
  nowhere: "no path reported",
} as const;

/**
 * One diagnostic: where it happened, what it said, and who said it.
 *
 * Two controls in a plain row rather than one control wrapping the other, because a
 * button inside a button is not markup a browser will render — the path is a route off
 * this surface and the rest of the row is the selection. So the row is a `<div>` and the
 * selection mark is written here instead of coming from `.list-row[aria-selected]`: a
 * `<div>` carrying `aria-selected` and no role would be a styling hook wearing an ARIA
 * attribute's name. `aria-current` on the control that sets the state is what announces
 * it.
 *
 * **The path with no route is a `disabled` button and not a `<span>`.** It used to be
 * the span, on the rule that a control which cannot act should not be drawn as one — and
 * that rule is about controls which *look live and do nothing*. `disabled` is the
 * browser's own statement that the press will not happen, it is drawn at half strength,
 * and the word beside it says which of the two facts this row is. Silence is what the
 * rule is against, and this row is the opposite of silent: without the disabled control
 * the reader sees a path with nothing beside it and concludes the dock simply does not
 * route to that file, which is a third thing that is not true.
 */
function DiagnosticLine({
  row,
  selected,
  onSelect,
  onOpen,
}: {
  row: DockRow;
  selected: boolean;
  onSelect: () => void;
  onOpen: (path: string) => void;
}) {
  const { diagnostic: d } = row;
  // `12:4`, `12`, or nothing — whichever the parser reported. Never a zero standing in
  // for a column it did not read.
  const at = d.line === null ? "" : d.column === null ? `:${d.line}` : `:${d.line}:${d.column}`;
  const where = d.path === null ? "" : `${d.path}${at}`;
  const route = d.path === null ? "nowhere" : row.onDisk ? "opens" : "dead";

  return (
    <div
      className="list-row"
      data-testid="diagnostic-row"
      style={{
        gap: "var(--sp-3)",
        // `.list-row[aria-selected="true"]`'s own pair, at the call site for the reason
        // in the docblock. The 2px border is already reserved in `transparent` by the
        // class, so marking a row moves no text.
        borderLeftColor: selected ? "var(--tervin-accent)" : undefined,
        background: selected ? "var(--tervin-panel)" : undefined,
      }}
    >
      {where !== "" &&
        (row.onDisk ? (
          <button
            className="file-link"
            data-testid="diagnostic-path"
            // `width: auto` overrides the class's `width: 100%`, which is right where
            // this control is a row of its own — the inspector's footer — and would
            // otherwise resolve the flex basis to the whole band and leave the message
            // beside it nothing.
            style={{ flex: "0 1 auto", width: "auto" }}
            // What it does and what it does not. Review is a diff surface: it selects a
            // file, and there is nothing in this product that opens one at a line.
            title={`Open ${d.path} in Review. Review shows the file's diff, not line ${d.line ?? "—"}.`}
            onClick={() => onOpen(d.path!)}
          >
            <PathLabel path={d.path!} />
            {at !== "" && (
              <span className="meta tabular" style={{ flex: "none" }}>
                {at}
              </span>
            )}
          </button>
        ) : (
          <button
            className="row"
            data-testid="diagnostic-path-plain"
            // `{true}` and not the bare attribute, which JSX would accept and mean the
            // same by. `docs/INDICATION.md` §5 claims to list *every* disabled control in
            // the tree and `indication.dom.test.tsx` finds them by grepping for
            // `disabled={`, so the shorthand is a control that is disabled and invisible
            // to the inventory that says so — which is the document quietly stopping
            // being one, for the sake of two characters.
            disabled={true}
            style={{
              flex: "0 1 auto",
              minWidth: 0,
              gap: "var(--sp-1)",
              // The redesign's half strength for a route that does not resolve. It is a
              // second mark and not the only one: `no route` is a word on the row.
              opacity: 0.5,
              background: "transparent",
              border: "none",
              padding: 0,
              color: "inherit",
              font: "inherit",
            }}
            title={`${where} — Tervin has not seen this path on disk, so there is nowhere to send you.`}
          >
            <PathLabel path={d.path!} />
            {at !== "" && (
              <span className="meta tabular" style={{ flex: "none" }}>
                {at}
              </span>
            )}
          </button>
        ))}

      <button
        className="grow truncate"
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        // The command is on the row rather than in a column of its own: at this width a
        // sixth field would take the message, which is the half being read.
        title={`${d.message} — from ${row.block.command}`}
        style={{
          background: "transparent",
          border: "none",
          padding: 0,
          textAlign: "left",
          color: "inherit",
          font: "inherit",
          minWidth: 0,
        }}
      >
        {d.message}
      </button>

      {d.source !== null && (
        <span className="meta" style={{ flex: "none" }}>
          {d.source}
        </span>
      )}

      <span
        className="meta dim"
        data-testid="diagnostic-route"
        style={{ flex: "none" }}
        title={
          route === "opens"
            ? "The parser saw this file on disk when the command finished."
            : route === "dead"
              ? "A route that does not resolve is not the same fact as one that does."
              : "The parser reported no file for this one, so there is no path to resolve."
        }
      >
        {ROUTE_WORD[route]}
      </span>
    </div>
  );
}
