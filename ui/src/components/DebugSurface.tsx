/**
 * Debug: the log in the well, and the diagnostics dock under it.
 *
 * Paper Chrome defines the Debug Bench as *Terminal with a log tab plus the diagnostics
 * dock*, and that sentence is the architecture: a composition of zones the workspace
 * already has, not a screen of its own. So there is **no second terminal here**. The tab
 * row is `TabStrip`, the same one the Terminal surface draws, with one trailing entry
 * for the log; choosing a shell tab from here puts that tab in front on the Terminal
 * surface, because that is where its panes are and unmounting a `TerminalPane` to draw a
 * second copy of one would close the PTY the user went looking for.
 *
 * The log renders **in the well** — `--tervin-well`, the well's own ink and hairline,
 * mono at `--text-secondary` — because a log is machine output and the well is the
 * material machine output is drawn on. Under Paper that keeps a screenshot of the log
 * the same artefact it is under Graphite, which is spec 20.5's whole point about the
 * well not moving with the chrome.
 *
 * ## What it shows, and what it does not
 *
 * Every line comes from `lib/logfeed`, which classifies what this window already
 * receives: the thread event stream including `runtime.unclassified`, and PTY lifecycle.
 * A source that has produced nothing is **absent from the filter rather than offered
 * empty** — `sourcesPresent` is what the control is built from — because a source listed
 * at zero is indistinguishable on screen from one that is broken.
 *
 * One absence, stated because a silent one is a defect:
 *
 * - **A line's stashed payload is not openable from here.** `LogLine.raw` carries the
 *   pointer `api.eventRawPayload` answers for, and it is carried rather than dropped —
 *   but the thing that opens one is the Bridge tab spec 21.8 builds, where the
 *   unclassified events are counted per runtime. A viewer here would be a second one.
 *
 * ## The dock under it
 *
 * `.diagnostics-dock` takes `--review-dock-h`, the token Review's dock reads, because
 * spec 21.3's rule is that the two layout modes do not each invent a dock geometry. What
 * it draws is `block-engine`'s parsed diagnostics — grouped by severity, each group a
 * count and a state word, collapsed below the highest severity present — and it draws the
 * parser's model rather than a second opinion about it. `DiagnosticsDock` below carries
 * the rest, including the two things it cannot do and says so instead of faking.
 *
 * ## Two behaviours that are the surface rather than decoration
 *
 * **A filter says what it excluded.** `312 lines · 40 hidden by filter` is drawn from
 * the same pass that produced the rows, so the two numbers cannot disagree. A filter
 * that silently drops lines is the same failure as the app doing something and not
 * saying so — and it is why the filters are *controls* and not menus. Every severity and
 * every source that has spoken is a word on the bar with its own pressed state, because
 * a `<select>` shows one word and hides the rest behind a click: "what is this hiding"
 * then costs an interaction to answer, on the one surface whose job is answering it.
 *
 * **The viewport does not move while you are scrolled up.** New lines append and the
 * view follows only when it was already at the live end — `atLiveEnd`, asked before the
 * lines are laid out. A log surface is exactly where someone is scrolled up reading, and
 * exactly where being yanked to the bottom loses their place. The way back is a strip
 * inside the well, the counterpart to `TerminalPane`'s: spec 15.5 refuses a second
 * new-lines counter in the status rail, so the affordance is in the well or nowhere.
 */

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
// A value import since the dock queries its own listing: `s.blocks` is History's result
// and History owns the filter on it, so this surface asks for its own scope.
import * as api from "../lib/api";
import {
  filterLines,
  hiddenCount,
  sourcesPresent,
  NO_LOG_FILTER,
  type LogFilter,
  type LogLine,
  type LogSource,
} from "../lib/logfeed";
import { atLiveEnd, describeBehind } from "../lib/viewport";
import { describeError, inspectorVisible, useWorkspace, type BlockDiagnostics } from "../lib/store";
import { PathLabel } from "./ReviewPanel";
import { Shortcut } from "./Shortcut";
import { TabStrip } from "../App";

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
 * A word per source rather than the union member, because `pty` is a name for the
 * mechanism and "shell" is a name for the thing a reader has in mind. The ids stay as
 * they are — they are the model's, and the model is not being renamed for a label.
 */
const SOURCE_LABEL: Record<LogSource, string> = {
  thread: "Agent events",
  adapter: "Adapter diagnostics",
  pty: "Shell lifecycle",
};

/** What each source is, for the reader deciding whether it is the one they want. */
const SOURCE_HINT: Record<LogSource, string> = {
  thread: "Only the agent event stream, including the events Tervin recorded and could not read",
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
  // `pty` line can age out from under a `pty` filter — and below two sources the control
  // is not drawn at all, which would leave every remaining line hidden by a filter with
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
    <div className="col grow" style={{ minWidth: 0, minHeight: 0 }}>
      <TabStrip
        trailing={{
          label: "Log",
          title: "What this window has seen happen: agent events, and panes starting and stopping",
          selected: true,
          // Already selected, so this is the same no-op that selecting the active shell
          // tab is — routed through `setSurface` rather than left as an empty function
          // so it is one call the rest of the app understands, and so pressing it answers
          // the nav badge exactly as arriving here does.
          onSelect: () => s.setSurface("debug"),
        }}
        // The panes are on the Terminal surface, so choosing a shell tab from here has
        // to take the surface with it — a tab activated from Debug and left behind
        // would be a selection nobody can see, which is the same argument the palette's
        // own tab rows make.
        onSelectTab={(tabId) => {
          s.setActiveTab(tabId);
          s.setSurface("terminal");
        }}
      />

      <div
        className="col grow"
        data-testid="debug-well"
        style={{
          minWidth: 0,
          minHeight: 0,
          position: "relative",
          // The well's own material and edge. `--tervin-well-line` and not
          // `--tervin-line`, for the reason spec 20.5 wrote at the well itself: a chrome
          // hairline around a dark slab under Paper reads as a bevel.
          border: "1px solid var(--tervin-well-line)",
          borderRadius: "var(--radius-panel)",
          background: "var(--tervin-well)",
          color: "var(--tervin-well-ink)",
          overflow: "hidden",
        }}
      >
        {/* Nothing has been recorded, so every setting of every control shows the same
            nothing — which is the rule the source control already follows one level
            down, applied to the bar as a whole. The sentence below is what this state
            has to say, and a filter bar over it is a control that cannot change it. */}
        {lines.length > 0 && (
          <Controls
            filter={filter}
            onChange={setFilter}
            typed={typed}
            onType={setTyped}
            sources={sources}
            shown={kept.length}
            hidden={hidden}
          />
        )}

        {/* One scroll container per well, which is the rule zone 3 already follows: two
            nested scrollers is how a wheel event ends up moving the wrong thing. */}
        <div
          ref={scroller}
          className="grow"
          data-testid="debug-lines"
          onScroll={onScroll}
          style={{
            overflow: "auto",
            minHeight: 0,
            padding: "var(--sp-3) var(--sp-4)",
          }}
        >
          {lines.length === 0 ? (
            <div className="empty">
              No log lines yet.{" "}
              <Shortcut action="thread.new" otherwise="New Thread in the command palette" />{" "}
              starts a Thread whose events are recorded here, and a pane that exits writes
              a line whether or not an agent is running.
            </div>
          ) : kept.length === 0 ? (
            // A different fact from the one above, and it owes a different sentence: the
            // feed has lines and this filter matched none of them. Naming what is
            // matched is what makes the miss readable.
            <div className="empty" data-testid="debug-no-match">
              No line matches this filter. Severity and source are exact matches and the
              text is matched against the whole line, which is the event kind and its
              summary.
            </div>
          ) : (
            kept.map((line, at) => <Line key={`${line.at}-${at}`} line={line} />)
          )}
        </div>

        {behind > 0 && (
          <div
            className="row well-strip"
            // Over the last line rather than taking a row from it, which is where
            // `TerminalPane`'s counterpart sits and for the same reason: the thing being
            // read is the log, and a bar that pushed it up would move what is being read
            // every time a line arrived.
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 6,
              gap: "var(--sp-3)",
              padding: "var(--sp-2) var(--sp-3)",
              alignItems: "center",
              justifyContent: "flex-end",
              borderTop: "1px solid var(--tervin-well-hairline)",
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

      <DiagnosticsDock />
    </div>
  );
}

/**
 * The three filters, and what they excluded.
 *
 * Controls rather than a menu, per spec 21.2: every setting is a state word that is on
 * screen whether or not it is the chosen one, and the count beside them says what they
 * took out. A `.well-strip`, because it sits inside the well's border and on its
 * material — the same decision the sticky command header and the jump-to-bottom strip
 * made one zone over.
 *
 * The words are grouped and each group wraps as a unit, in the same shape and at the
 * same `--sp-1` as `HistorySurface`'s filter row, so the product's two filter rows read
 * as one thing. Wrapping rather than clipping because the well is as narrow as zone 2
 * leaves it and a control that has been cut off the end of a bar is a filter nobody can
 * see is on.
 */
function Controls({
  filter,
  onChange,
  typed,
  onType,
  sources,
  shown,
  hidden,
}: {
  filter: LogFilter;
  onChange: (filter: LogFilter) => void;
  typed: string;
  onType: (text: string) => void;
  sources: LogSource[];
  shown: number;
  hidden: number;
}) {
  return (
    <div
      className="row well-strip"
      data-testid="debug-filters"
      style={{
        flex: "none",
        gap: "var(--sp-2)",
        padding: "var(--sp-2) var(--sp-3)",
        flexWrap: "wrap",
        borderBottom: "1px solid var(--tervin-well-hairline)",
        alignItems: "center",
      }}
    >
      <div className="row" style={{ gap: "var(--sp-1)", flexWrap: "wrap" }}>
        {SEVERITIES.map((severity) => (
          <FilterWord
            key={severity}
            on={filter.severity === severity}
            label={severity}
            title={
              `Only ${severity} lines. Severity is matched exactly rather than as a ` +
              `floor, so this hides the other three.`
            }
            onToggle={() =>
              onChange({ ...filter, severity: filter.severity === severity ? null : severity })
            }
          />
        ))}
      </div>

      {/* Below two sources there is nothing to choose between, and the words are the
          sources that have actually produced a line — a source offered at zero is the
          app claiming to read something it is not. */}
      {sources.length > 1 && (
        <div className="row" style={{ gap: "var(--sp-1)", flexWrap: "wrap" }}>
          {sources.map((source) => (
            <FilterWord
              key={source}
              on={filter.source === source}
              label={SOURCE_LABEL[source]}
              title={`${SOURCE_HINT[source]}. Only sources that have produced a line are offered.`}
              onToggle={() =>
                onChange({ ...filter, source: filter.source === source ? null : source })
              }
            />
          ))}
        </div>
      )}

      <div className="row" style={{ gap: "var(--sp-2)", flex: "0 1 220px", minWidth: 0 }}>
        {/* A word rather than a placeholder. `input::placeholder` is `--tervin-dim`,
            which is the chrome's, and the chrome's greys are read against a near-white
            panel — on the well it is either invisible or a light mark in the dark. A
            label beside the field takes `.well-strip .meta`, which is measured against
            both of the well's surfaces. */}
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
            flex: "1 1 auto",
            // The well's own vocabulary, for the reason `ScrollbackStrip` gives at the
            // one other field down here: `input` in `base.css` paints `--tervin-bg`
            // behind `--tervin-ink`, which under Paper is a near-white slab with
            // near-black text in the middle of the dark rectangle.
            background: "transparent",
            color: "var(--tervin-well-ink)",
            // Bordered, unlike that field: this one is not the only thing in its bar and
            // an empty box with no edge and no placeholder is a control nobody can find.
            border: "1px solid var(--tervin-well-hairline)",
            padding: "0 var(--sp-3)",
          }}
        />
      </div>

      {/* Both numbers from one pass, and the second half absent when nothing was
          excluded: `0 hidden by filter` is a sentence about a filter that is not doing
          anything. Tabular because both move while this bar is on screen. */}
      <span className="meta tabular truncate grow" data-testid="debug-counts">
        {shown} {shown === 1 ? "line" : "lines"}
        {hidden > 0 ? ` · ${hidden} hidden by filter` : ""}
      </span>
    </div>
  );
}

/**
 * One setting of one filter: the word it selects by, and whether it is selected.
 *
 * A `.btn.btn-xs` carrying `aria-pressed`, which is `HistorySurface`'s `Filter` and
 * `SettingsPanel`'s `Choice` — the same control, so the two filter rows in the product
 * are the same control twice rather than two ideas about what a filter looks like.
 *
 * The mark is `--tervin-well-accent` and not the chrome accent those two draw. This is
 * the only pressed control in the product that lives inside the well, and `base.css`
 * states the reason at `.well-strip :focus-visible`, with `design/well.test.ts` refusing
 * a chrome colour in a well rule: the chrome accent under Paper measures 3.19:1 against
 * the well, which is an outline nobody would find. So this call site is recorded in
 * `design/components.test.ts` as its own case rather than as a ninth copy of the pair —
 * a rule collapsing those eight would give this one the wrong teal.
 */
function FilterWord({
  on,
  label,
  title,
  onToggle,
}: {
  on: boolean;
  label: string;
  title: string;
  onToggle: () => void;
}) {
  return (
    <button
      className="btn btn-xs"
      aria-pressed={on}
      title={title}
      onClick={onToggle}
      style={{
        borderColor: on ? "var(--tervin-well-accent)" : undefined,
        color: on ? "var(--tervin-well-accent)" : undefined,
      }}
    >
      {label}
    </button>
  );
}

/**
 * One line: when, where from, and what happened.
 *
 * The timestamp is the source's own, cut to its time of day — the date is the same for
 * every line in a window's life, and repeating it down the left edge would push the
 * sentence right for no information. The whole timestamp is on the row's `title`, which
 * is where a line copied out of an event store has to be readable in full.
 *
 * The severity is a word and a dot rather than a colour alone, per `docs/DESIGN.md`: a
 * state reads as a word, with colour reinforcing it.
 */
function Line({ line }: { line: LogLine }) {
  return (
    <div
      className="row mono"
      title={`${line.at} · ${line.source}`}
      style={{
        gap: "var(--sp-3)",
        alignItems: "baseline",
        fontSize: "var(--text-secondary)",
        // 1.55, which is the well's own reading measure rather than a terminal's. The
        // grid a shell draws into is 1.0 by definition — a row is a cell — and this is
        // Tervin's own prose about what happened, wrapped across lines, so it takes the
        // looser leading a paragraph needs to be readable at 12px.
        lineHeight: 1.55,
      }}
    >
      <span className="tabular" style={{ flex: "none", color: "var(--tervin-well-ink-2)" }}>
        {timeOf(line.at)}
      </span>
      <span
        className={`dot dot-${SEVERITY_TONE[line.severity]}`}
        style={{ flex: "0 0 5px", alignSelf: "center" }}
        aria-hidden="true"
      />
      <span style={{ flex: "none", color: "var(--tervin-well-ink-2)" }}>{line.severity}</span>
      {/* `overflow-wrap: anywhere` rather than a truncation: a line here is a sentence
          about what happened and the half that says what went wrong is at the end. */}
      <span className="grow" style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        {line.text}
      </span>
    </div>
  );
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
 * this dock redesigning a vocabulary spec 21.3 says it renders — and `hint` is here
 * because `api.Severity` has four members, not because the parser can emit one.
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
 * parser *observed* it on disk. Everything else — a path it checked and did not find, a
 * path past its 200-check bound, a diagnostic with no path — is drawn as text, because a
 * control that fails when it is pressed is worse than no control. Two absences go with
 * that and neither is silent:
 *
 * - **Review opens a file, not a line.** `spec_file.md` asks for a stack frame that opens
 *   the file at the line; Review is a diff surface and selects a file. The line and
 *   column are on the row because the parser reported them, and the route's own title
 *   says what it will and will not do.
 * - **A port is a number this command printed, and nothing more.** The brief asks for the
 *   port to name the process holding it. Tervin does not ask the system what is listening,
 *   so the strip says the numbers were read out of the output rather than implying they
 *   are live.
 *
 * **The selection drives zone 4 rather than a fifth panel of its own.** Selecting a row
 * moves the inspector's subject to the Thread whose Block produced it, through
 * `activeThreadId` — the field `inspectorSubjectId` already reads. It does that only
 * while zone 4 is drawn: `activeThreadId` is also what the Agents and Plan surfaces
 * select by, and moving it from a dock the user cannot see the effect of would be a click
 * changing something somewhere else. A Block with no Thread, or one whose Thread this
 * window no longer holds, moves nothing and the row says which command it came from
 * instead.
 */
function DiagnosticsDock() {
  const s = useWorkspace();
  // The row the reader last pressed, by `DockRow.key`. Local, because it is about one
  // visit to this surface — what it *drives* is in the store, and that is the field zone
  // 4 was already reading.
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
   * ticked "Bookmarked" over there and came here would watch a build fail in the well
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

  /** What a row's press does: mark it, and move zone 4's subject if it has one to move. */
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
    <div className="diagnostics-dock" data-testid="diagnostics-dock">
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
            Tervin could not read the recent commands, so it cannot say what any of them
            reported. {queryProblem}
          </div>
        ) : reporting.length > 0 && read === 0 ? (
          // The counterpart to the store's silent catch: the summaries say these
          // commands reported something and not one body came back. Saying so is the
          // difference between a gap and a dock that looks like it works. Keyed on how
          // many Blocks were *read* rather than on how many rows came out of them, so a
          // Block that answered with nothing is not reported as a failure to answer.
          <div className="empty">
            {reporting.length} {reporting.length === 1 ? "command" : "commands"} in this list
            reported an error or a warning and Tervin could not read{" "}
            {reporting.length === 1 ? "it" : "them"} back. Leaving this surface and
            returning asks again.
          </div>
        ) : (
          <div className="empty">
            No command in this list reported an error or a warning.{" "}
            <Shortcut action="surface.terminal" otherwise="Terminal in the command palette" />{" "}
            is where a command runs, and whatever its output names appears here when it
            finishes.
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
 * silently — which is the rule the log one zone up already follows.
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
 * One diagnostic: where it happened, what it said, and who said it.
 *
 * Two controls in a plain row rather than one control wrapping the other, because a
 * button inside a button is not markup a browser will render — the path is a route off
 * this surface and the rest of the row is the selection. So the row is a `<div>` and the
 * selection mark is written here instead of coming from `.list-row[aria-selected]`: a
 * `<div>` carrying `aria-selected` and no role would be a styling hook wearing an ARIA
 * attribute's name. `aria-current` on the control that sets the state is what announces
 * it.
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
          <span
            className="row"
            data-testid="diagnostic-path-plain"
            style={{ flex: "0 1 auto", minWidth: 0, gap: "var(--sp-1)" }}
            title={`${where} — Tervin has not seen this path on disk, so there is nowhere to send you.`}
          >
            <PathLabel path={d.path!} />
            {at !== "" && (
              <span className="meta tabular" style={{ flex: "none" }}>
                {at}
              </span>
            )}
          </span>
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
    </div>
  );
}
