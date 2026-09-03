/**
 * History.
 *
 * Every command Tervin has seen, searchable months later. This is the surface that
 * makes Blocks worth capturing: a shell's own history holds command text and nothing
 * else, so "what was the flag that fixed the build in March" is unanswerable in a
 * normal terminal — the output, the exit code, and the directory are all gone.
 *
 * Search runs against SQLite FTS5 over command *and* output, which is the part a shell
 * cannot do. Filters narrow by status, bookmark, project, tag and host, because on a
 * machine with a year of history a text query alone returns too much.
 *
 * ## One column, grouped by session
 *
 * The redesign draws this surface as a single column — the header, the row that narrows
 * the list, then the list — and the rows are grouped under the session they were run in.
 * It was a `TwoColumn`, and the supporting column held what the results add up to; that
 * is a band at the foot now, behind a disclosure, because it is a summary of the list and
 * not a second reading of it.
 *
 * What a session is, is a decision this file makes and `sessionOf` states: one pane, one
 * project, one branch, one calendar day. It is deliberately not "one pane", which would
 * put a week of a long-lived shell under one heading, and deliberately not "one hour",
 * which would be a number nobody could predict. The header claims a project and a branch,
 * so both are in the key — a header may not name a branch half its rows were not on.
 *
 * ## Repeats are drawn one per row, on purpose
 *
 * The design this was built to collapses a repeated command into one row with `×6` on it
 * and a duration written as a range. It is a real feature and it is not here, because
 * collapsing rows means deciding that two commands are *the same* — and that decision has
 * to be visible and reversible before the list is allowed to hide a row behind it. The
 * row is `BlocksPanel`'s: the badge, the range and the control that opens the collapse
 * belong on it, and none of the three can be drawn from the group header this file owns.
 * So the rows are drawn uncollapsed and the badge is not drawn at all. A `×6` over rows
 * that were merely similar is a claim about six commands, and there is no honest half of
 * that feature to ship first.
 *
 * ## Why the filters are what they are
 *
 * Each one answers a question people actually ask. "Failed only" is how you find the
 * error you half-remember. "Bookmarked" is the deliberate archive. "This project" is
 * the difference between your history and everyone's. There is no date picker: `since`
 * exists in the backend, and a calendar widget is a worse way to reach it than typing
 * a word into a search box that already searches output.
 *
 * They fall into two kinds, and the split is the reason the counted chips can carry
 * numbers at all:
 *
 * - **Failed, Slow and Noted filter the rows already in hand.** Nothing is re-queried, so
 *   the number on each chip is exactly the number of rows pressing it would leave — and
 *   it stays exact as the others are pressed, because each count is taken with the other
 *   active chips applied. `All` is the same set with none of them on.
 * - **Bookmarked, This project, the tag chips and the host select are SQL.** Pressing one
 *   asks a different question of the database, and what comes back cannot be derived from
 *   what is on screen — so those chips carry no count rather than a guessed one.
 *
 * The cost of the first kind is written down here because it is real: `Failed` used to go
 * to the backend as `statuses`, which reached failures older than the newest {@link
 * QUERY_LIMIT} matches. It no longer does, so its reach is the page in hand. What replaces
 * that reach is the search box, which is still FTS5 over every Block ever recorded — and
 * the count line says when the page is a page, so the narrowing is never silently partial.
 *
 * Host is the one filter whose control is not always here. Its vocabulary is the set of
 * machines Blocks have actually been recorded on, and on a machine that has never had a
 * remote Block that set has one entry — so the control would offer a choice between
 * "everything" and "everything". It appears at two, which is the first point at which
 * selecting a host changes what the list shows.
 *
 * The host *column* on each row is raised at the same count and for the same reason: two
 * machines is where a name beside a command starts telling two rows apart. A Block whose
 * host was never reported is drawn `unknown` there and is in no option in the control,
 * because `all_hosts` in `block-engine` excludes it — it is a label, not a filter value,
 * and inventing a sentinel to select would be offering a machine nobody can identify.
 *
 * ## A row's detail goes beside the list, not under it
 *
 * `BlocksPanel` drew an opened row's body underneath it, which pushed every row below it
 * down the page: opening the thing you were looking at moved everything else you were
 * looking at, and in a list you are *scanning* that is the one motion that costs you your
 * place. So the detail goes into zone 4, which is a 330px column that is already there,
 * already the right width, and already where the design's own mockups draw a panel about
 * one run. A second right-hand column of History's own would be two panels competing for
 * one edge, which is worse than the body it replaced.
 *
 * **Whether zone 4 can take it is not always yes, and this surface does not decide.**
 * {@link historyDetailPlace} does, and it answers with the reason as well as the place —
 * the window too narrow for the column, the user having it closed, or a permission
 * request already on it. In all three the body opens under the row exactly as before, and
 * the row of controls says which of the three it was. Falling back is the right answer
 * rather than refusing: the inline body works, and a narrow window is not a reason to
 * take a reading of a Block away. Saying nothing would not be — a detail that quietly
 * chose the other rendering is the same silence, one level up.
 *
 * The selection itself lives in the store, because the panel that draws it is a *sibling*
 * of this surface in `App.tsx` rather than a child of it. It is deliberately not cleared
 * on the way out: leaving History and coming back should put you back on the row you were
 * reading, and `inspectorBlockId` resolves it against the rows in hand, so one that fell
 * out of the query resolves to nothing rather than to a stale card.
 */

import { useEffect, useMemo, useState } from "react";
import * as api from "../lib/api";
import { historyDetailPlace, useWorkspace } from "../lib/store";
import { BlocksPanel, formatBytes, formatDuration, toneForStatus } from "./BlocksPanel";
import { PromptHistory } from "./PromptHistory";
import { FilterChip, SurfaceHeader } from "./Surface";
import { t } from "../lib/strings";

/**
 * How many Blocks one query asks for.
 *
 * 300 is what this surface has always asked for and what `store.readBlockDiagnostics`
 * already documents as the answer's size. It is a page rather than a bound on the
 * archive, which is why the number is named here rather than written at the call site:
 * the count line reads it back to say when the list it is describing is a page, and a
 * literal in two places would let the sentence and the query disagree about where the
 * cut is.
 */
const QUERY_LIMIT = 300;

/**
 * How long a command has to have taken to count as slow, in milliseconds.
 *
 * A second, and it is not a taste: `formatDuration` in `BlocksPanel` switches from
 * milliseconds to seconds at exactly 1000, so this is the threshold at which the number
 * already on the row changes shape. A chip whose cut lands anywhere else would be
 * splitting a column of `900ms` and `1100ms` at a place nothing on screen marks.
 */
const SLOW_MS = 1000;

/**
 * How many tag chips the control row draws.
 *
 * Six, unchanged from before the redesign: the row also holds a search field, four
 * counted chips, two toggles and the host select, and a vocabulary that grows without
 * bound would push all of them onto a third line. Nothing is unreachable past it — a tag
 * is words in the search box, which searches notes.
 */
const TAG_CHIPS = 6;

/**
 * What the controls row says when a row's detail cannot go into zone 4.
 *
 * A table keyed on `historyDetailPlace`'s own `why`, so the three conditions and the
 * three sentences are one list rather than a chain of ternaries in the render: a fourth
 * reason added to the store is then a type error here rather than a condition that
 * silently prints nothing.
 */
const DETAIL_ELSEWHERE = {
  narrow: "history.detail.narrow",
  closed: "history.detail.closed",
  request: "history.detail.request",
} as const;

/**
 * Two kinds of history, which are genuinely different things.
 *
 * Commands are what you ran; prompts are what you asked. They live on one surface because
 * both answer "what was I doing" — and in separate views because a search that returns
 * both is a search that returns neither well.
 */
type View = "commands" | "prompts";

/** The three narrowings that filter rows already in hand. */
type Narrowing = "failed" | "slow" | "noted";

/**
 * Each narrowing, and the question it asks of one Block.
 *
 * A table rather than three conditions spread through the render, because two things read
 * it and they must not disagree: the list is filtered by every active `holds`, and each
 * chip's count is taken with its own `holds` plus every *other* active one. Written twice,
 * a chip would eventually say 6 above a list of 5.
 *
 * `failed` is the predicate `BlocksPanel` draws its own failure narrowing with — a
 * non-zero exit *or* a parsed error — rather than `status === "failed"` alone. That
 * matters because a build can exit 0 having printed errors, and the chip's label promises
 * both.
 */
const NARROWINGS: readonly {
  id: Narrowing;
  label: "history.filter.failed" | "history.filter.slow" | "history.filter.noted";
  hint:
    | "history.filter.failed.hint"
    | "history.filter.slow.hint"
    | "history.filter.noted.hint";
  holds: (block: api.BlockSummary) => boolean;
}[] = [
  {
    id: "failed",
    label: "history.filter.failed",
    hint: "history.filter.failed.hint",
    holds: (b) => b.status === "failed" || b.error_count > 0,
  },
  {
    id: "slow",
    label: "history.filter.slow",
    hint: "history.filter.slow.hint",
    // Never a Block with no duration recorded. An unknown length is not a short one, and
    // a row that ran for an unknown time is not evidence either way about this chip.
    holds: (b) => b.duration_ms !== null && b.duration_ms >= SLOW_MS,
  },
  {
    id: "noted",
    label: "history.filter.noted",
    hint: "history.filter.noted.hint",
    holds: (b) => b.note !== null && b.note.trim() !== "",
  },
];

export function HistorySurface() {
  const s = useWorkspace();
  const [view, setView] = useState<View>("commands");
  const [query, setQuery] = useState("");
  const [narrowed, setNarrowed] = useState<ReadonlySet<Narrowing>>(() => new Set());
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [thisProject, setThisProject] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  // A host handed across by the Connections panel's history link, or null. Read as the
  // filter's starting value — the link is a cross-navigation, and a filter kept in local
  // state would otherwise mount empty and show everyone's commands under a click that
  // promised one machine's.
  const [host, setHost] = useState<string | null>(() => useWorkspace.getState().historyHost);
  const [hosts, setHosts] = useState<string[]>([]);

  // Consumed, not merely read: leaving History and coming back should arrive unfiltered
  // rather than resurrecting a choice the user already walked away from.
  //
  // On every arrival rather than only the first, and that is the whole of it. The
  // ⇧⌘O overlay layers over any surface, History included, so the panel's history link
  // is regularly pressed while this component is already mounted — and a mount-only read
  // made both halves of that click no-ops: the overlay closed, the filter did not move,
  // and the host stayed in the store until some later mount, days and a different task
  // away, opened History pre-filtered to a machine nobody had asked about.
  useEffect(() => {
    const handed = s.historyHost;
    if (handed === null) return;
    setHost(handed);
    useWorkspace.getState().setHistoryHost(null);
  }, [s.historyHost]);

  const blockCount = s.blocks.length;
  const runningCount = Object.keys(s.runningBlocks).length;

  // The tag vocabulary comes from what has actually been tagged. Offering a fixed set
  // would invite tags nobody uses — and today it comes back empty, because nothing in
  // the interface writes a tag yet: the column, the query and `block_set_tags` are all
  // real, and the control that would call it has not been built. So this row renders
  // nothing on a fresh install, which is the honest rendering of an empty vocabulary and
  // not a filter that has stopped working.
  //
  // A failed read is swallowed, and this is the one place in the sweep where that is
  // the honest choice rather than the lazy one: this effect re-runs on every change in
  // the Block count, so a sentence here would be re-raised by the next command to
  // finish, and the row it would explain is a *narrowing* filter — losing it leaves
  // every Block visible rather than hiding any. What is unreadable is the vocabulary,
  // not the history; the list below is read by `refreshBlocks`, which does say so.
  useEffect(() => {
    void api.blockTagsAll().then(setTags).catch(() => {});
  }, [blockCount]);

  // The same argument for hosts, with one difference: this vocabulary fills itself. A
  // Block records the host OSC 7 last named, so `local` is there from the first command
  // and a second name appears the moment one forms on the far side of an `ssh`. The
  // selection is dropped if the machine leaves the list, because a filter naming a host
  // with no Blocks would return nothing and look like a broken search.
  useEffect(() => {
    void api
      .blockHostsAll()
      .then((found) => {
        setHosts(found);
        setHost((current) => (current && found.includes(current) ? current : null));
      })
      // Swallowed on the same reasoning as the tags above, including the re-run.
      .catch(() => {});
  }, [blockCount]);

  // This surface is the *only* writer of the block query.
  //
  // Previously both this and BlocksPanel called `refreshBlocks`, which writes
  // `blockFilter` — so each re-triggered the other. The panel is now purely a renderer
  // and every filter lives here, debounced so typing does not run a query per
  // keystroke. The filter is deliberately built fresh rather than spread from the
  // store: reading `blockFilter` here would reintroduce the feedback edge.
  //
  // The three counted chips are absent from it on purpose — see the note at the top of
  // this file. They narrow the answer rather than the question, which is what lets each
  // of them say how many rows it would leave.
  useEffect(() => {
    const handle = setTimeout(() => {
      void useWorkspace.getState().refreshBlocks({
        text: query.trim() || null,
        bookmarked_only: bookmarkedOnly || undefined,
        project: thisProject ? currentProject() : null,
        tags: tag ? [tag] : [],
        host,
        limit: QUERY_LIMIT,
      });
    }, 140);
    return () => clearTimeout(handle);
  }, [query, bookmarkedOnly, thisProject, tag, host]);

  /** The rows the chips leave, which is what the list draws and what the counts count. */
  const shown = useMemo(
    () => s.blocks.filter((b) => NARROWINGS.every((n) => !narrowed.has(n.id) || n.holds(b))),
    [s.blocks, narrowed],
  );

  /**
   * How many rows pressing this chip would leave.
   *
   * Its own predicate, plus every *other* active one — so with `Failed` on, the number on
   * `Slow` is how many failures were slow, which is what pressing it does. Counting each
   * chip in isolation would put a number on the row that no press could produce.
   */
  function countFor(chip: (typeof NARROWINGS)[number]): number {
    return s.blocks.filter(
      (b) =>
        chip.holds(b) &&
        NARROWINGS.every((n) => n.id === chip.id || !narrowed.has(n.id) || n.holds(b)),
    ).length;
  }

  function toggle(id: Narrowing) {
    setNarrowed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const filtered = Boolean(
    query.trim() || narrowed.size > 0 || bookmarkedOnly || thisProject || tag || host,
  );

  // Where a row's detail is drawn, and — when it is not zone 4 — which of the three
  // conditions took it. Read here rather than reasoned about here: the panel asks the
  // same function, so the sentence this surface prints and the card the panel draws
  // cannot end up describing two different arrangements.
  const place = historyDetailPlace(s);

  return (
    // `min-height: auto` refuses to shrink below its content, so `overflow` on a child
    // has nothing to clip against — the same reason the Ledger states it.
    <div
      className="col grow"
      style={{ gap: "var(--sp-6)", padding: "var(--sp-4)", minWidth: 0, minHeight: 0 }}
    >
      {/* The header and the view switch share a band, and `flex-end` puts the two on one
          baseline: the stacks have different heights and it is their last lines that
          should line up. Which of the two histories you are reading is a fact about the
          whole surface rather than a narrowing of a list, which is why it sits up here
          with the title and not in the row of chips. */}
      <div
        className="row"
        style={{ gap: "var(--sp-7)", alignItems: "flex-end", flexWrap: "wrap", flex: "none" }}
      >
        <div className="grow" style={{ minWidth: 220 }}>
          <SurfaceHeader kicker="history" title={t("history.title")} line={t("history.line")} />
        </div>
        <ViewSwitch view={view} onChange={setView} />
      </div>

      {view === "prompts" ? (
        <>
          <div
            className="grow"
            style={{ display: "grid", gridTemplateRows: "minmax(0, 1fr)", minHeight: 0, minWidth: 0 }}
          >
            <PromptHistory />
          </div>
          <PromptsAbout />
        </>
      ) : (
        <>
          <div
            className="row"
            // 9px, the gap the redesign gives a row of controls that are one instrument: a
            // field and the chips that narrow what it found.
            style={{ gap: "var(--dc-3)", flexWrap: "wrap", flex: "none" }}
            role="group"
            aria-label={t("history.controls.label")}
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("history.search.placeholder")}
              aria-label={t("history.search.label")}
              spellCheck={false}
              autoComplete="off"
              data-testid="history-search"
              style={{
                // 400px, and it does not grow. Past 400 the field is longer than anything
                // anybody types into it, and growing it in a row that wraps would strand
                // the chips against the far edge of a wide window with the field they
                // narrow a thousand pixels away.
                //
                // Written as the basis rather than as a `max-width`, which is what this
                // was: a cap inside zone 2 is how a surface refuses the width it was
                // given, and `app.density.dom.test.tsx` is right to fail one. The shrink
                // is kept, so at 720 the field gives way rather than forcing a scroll.
                flex: "0 1 400px",
                height: "var(--h-32)",
                padding: "0 var(--dc-5)",
                borderRadius: "var(--radius-panel)",
                background: "transparent",
              }}
            />

            {/* `All` is a setting rather than a label, which is the Debug surface's rule
                and the same argument: without it the only way back from a chip is to
                remember which ones you pressed. It is pressed exactly when none of the
                three are, and its count is the page the query returned. */}
            <FilterChip
              label={`${t("history.filter.all")} ${s.blocks.length}`}
              why={t("history.filter.all.hint")}
              selected={narrowed.size === 0}
              onSelect={() => setNarrowed(new Set())}
            />
            {NARROWINGS.map((chip) => (
              <FilterChip
                key={chip.id}
                // The count is in the label because that is where the reference build
                // draws it and because `FilterChip` takes a string: a second slot for a
                // number would be a component change made for one surface. It is a real
                // count of a real list — see `countFor`.
                label={`${t(chip.label)} ${countFor(chip)}`}
                why={t(chip.hint)}
                selected={narrowed.has(chip.id)}
                onSelect={() => toggle(chip.id)}
              />
            ))}

            {/* The two that are SQL, and the reason they carry no number is at the top of
                this file: pressing one asks the database a different question, and the
                answer is not in the rows on screen to be counted. */}
            <FilterChip
              label={t("history.filter.bookmarked")}
              why={t("history.filter.bookmarked.hint")}
              selected={bookmarkedOnly}
              onSelect={() => setBookmarkedOnly((v) => !v)}
            />
            <FilterChip
              label={t("history.filter.thisProject")}
              why={t("history.filter.thisProject.hint")}
              selected={thisProject}
              onSelect={() => setThisProject((v) => !v)}
            />
            {tags.slice(0, TAG_CHIPS).map((name) => (
              <FilterChip
                key={name}
                label={name}
                why={t("history.filter.tag", { name })}
                selected={tag === name}
                onSelect={() => setTag((current) => (current === name ? null : name))}
              />
            ))}
            {/* Below two machines there is nothing to choose between, and a control
                whose every setting shows the same rows is a control that does
                nothing. See the note at the top of this file. */}
            {hosts.length > 1 && (
              <select
                value={host ?? ""}
                aria-label={t("history.filter.host")}
                // The middle clause went: how a Block gets its host is the mechanism, it
                // is written out at the top of this file, and a reader choosing a machine
                // cannot act on it. What is left is the two halves they can — what the
                // control narrows to, and the one value it will not offer.
                title={t("history.filter.host.hint")}
                onChange={(e) => setHost(e.target.value || null)}
                style={{
                  // The chips' rung, not the form controls' elsewhere: a control two
                  // pixels off its neighbours reads as a different kind of thing in a row
                  // where it is the same kind of thing.
                  height: "var(--h-28)",
                  padding: "0 var(--sp-3)",
                  borderRadius: "var(--radius-panel)",
                  fontSize: "var(--text-secondary)",
                  borderColor: host ? "var(--tervin-accent)" : undefined,
                  color: host ? "var(--tervin-accent)" : undefined,
                }}
              >
                <option value="">{t("history.filter.host.all")}</option>
                {hosts.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}

            {/* Tabular because two of these numbers move while the row is on screen: a
                command finishing takes one off `running` and puts one on the count beside
                it, and proportional figures reflow the whole line to do it. */}
            <span className="meta tabular truncate" data-testid="history-count">
              {countLine({
                shown: shown.length,
                matched: s.blocks.length,
                running: runningCount,
                filtered,
              })}
            </span>

            {/* Where a row opens, said only when it is not the panel.
                Nothing is drawn in the good case: the column is on screen beside the
                list, which is a better answer than a sentence saying it is. */}
            {place.where === "list" && (
              <span className="meta truncate" data-testid="history-detail-where">
                {t(DETAIL_ELSEWHERE[place.why])}
              </span>
            )}
          </div>

          {/* A grid row of `minmax(0, 1fr)` so the list takes the rest of the surface and
              still lets its own scroller clip — the Ledger's note has the long form of
              why a flex child cannot say this from outside. */}
          <div
            className="grow"
            style={{ display: "grid", gridTemplateRows: "minmax(0, 1fr)", minHeight: 0, minWidth: 0 }}
          >
            {/* The column follows the control above it: `hosts` is the vocabulary the
                filter is built from, so a machine that has never recorded a remote Block
                gets neither, and the two can never disagree about how many machines this
                history holds. */}
            <BlocksPanel
              blocks={shown}
              failuresOnly={narrowed.has("failed")}
              hostColumn={hosts.length > 1}
              filtered={filtered}
              // Handed over only when there is somewhere for a detail to go, and its
              // presence is what puts the panel into selection mode — so the fallback
              // needs no second flag and cannot disagree with the sentence above.
              // Pressing the selected row again clears it, which is the same gesture
              // that closed the inline body and the only one that needs no pointer.
              selectedId={s.historyBlockId}
              onSelect={
                place.where === "inspector"
                  ? (id) => s.setHistoryBlock(id === s.historyBlockId ? null : id)
                  : undefined
              }
              groupHeader={(block, index, list) => {
                const key = sessionOf(block);
                // Only the first row of a run begins a group. The list is newest-first, so
                // a session is a contiguous slice of it and the scan forward below is what
                // gives the header a count of rows that are actually under it.
                if (index > 0 && sessionOf(list[index - 1]!) === key) return null;
                let end = index + 1;
                while (end < list.length && sessionOf(list[end]!) === key) end += 1;
                return <SessionHeader blocks={list.slice(index, end)} />;
              }}
            />
          </div>

          <HistoryDetail />
        </>
      )}
    </div>
  );
}

/**
 * What the count line says, and what it refuses to say.
 *
 * Both numbers are real and neither is the archive: `matched` is what the query answered
 * with and `shown` is what the chips left of it. When they are equal the line says one
 * number, because "47 of 47" is a fraction drawn to say nothing.
 *
 * "No matches" before "Nothing captured yet", because `s.blocks` is the answer to the
 * query this surface last sent rather than the archive. A filter that matched nothing made
 * a machine holding a year of history report that it had never captured a command — an
 * absence nothing looked for.
 *
 * The running count is named separately rather than added in. A Block is written when it
 * finishes, so a running command is in neither the query nor the number it produced, and
 * folding it into one total would make the line disagree with the rows underneath it.
 *
 * The last clause is the honest half of the page: at exactly {@link QUERY_LIMIT} rows the
 * query stopped counting rather than ran out, so every number on the row is a number about
 * that page. Saying so is what keeps `Failed 3` from reading as "three failures, ever".
 */
function countLine(counts: {
  shown: number;
  matched: number;
  running: number;
  filtered: boolean;
}): string {
  const { shown, matched, running, filtered } = counts;
  return [
    matched === 0
      ? filtered
        ? t("history.count.noMatches")
        : running === 0
          ? t("history.count.nothingCaptured")
          : null
      : shown === matched
        ? t("history.count.blocks", { n: matched })
        : t("history.count.shownOf", { shown, matched }),
    running > 0 ? t("history.count.running", { n: running }) : null,
    matched > 0 ? t("history.count.searches") : null,
    matched >= QUERY_LIMIT ? t("history.count.capped", { n: QUERY_LIMIT }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * What makes two Blocks part of the same session.
 *
 * Four things, and each one is in the key because the header above the group claims it:
 * the pane it ran in, the project, the branch, and the day. A group headed
 * `tervin · main` whose third row was run on another branch would be the header lying
 * about its own rows, and a pane left open across midnight would put yesterday's work
 * under `Today`.
 *
 * A tab joins them, for the reason `BlocksPanel`'s explanation cache uses one: it is the
 * character none of the four can contain, and a key built with a space would make two
 * different sessions the same string as soon as a project had one in its name.
 *
 * A session is *contiguous*, not a bucket: the list is newest-first, so returning to a
 * pane after an hour in another one starts a second group with the same key. That is
 * deliberate — the heading says when, and two separate sittings are two separate answers
 * to "what was I doing".
 */
function sessionOf(block: api.BlockSummary): string {
  return [
    block.pane_id,
    block.project ?? "",
    block.git_branch ?? "",
    new Date(block.started_at).toDateString(),
  ].join("\t");
}

/**
 * The heading over one session's rows.
 *
 * Everything on it is read off the rows underneath: the day and the times from their own
 * timestamps, the name from the project and branch they recorded, the count by counting
 * them. There is no total behind the count — a session's full length is not a number this
 * surface has, because the query answered with a page — so the header says how many rows
 * are here rather than how many of some larger number they are.
 *
 * **The time range was the one thing a narrow window dropped**, and it was the right thing
 * to drop: every row underneath already carries its own time, so the range is a summary of
 * what is on screen, while the project and branch appear nowhere else on the row. The
 * threshold that chose between the two renderings was 860px and the window config refuses
 * anything under 1280, so the range is always drawn and the argument is kept here rather
 * than in a branch nothing enters.
 */
function SessionHeader({ blocks }: { blocks: readonly api.BlockSummary[] }) {
  // Newest-first, so the first row is where the session got to and the last is where it
  // started. The range is written the way it was lived rather than the way it is sorted.
  const latest = blocks[0]!;
  const earliest = blocks[blocks.length - 1]!;
  const name =
    [latest.project, latest.git_branch].filter(Boolean).join(" · ") ||
    t("history.group.noProject");
  const from = clock(earliest.started_at);
  const to = clock(latest.started_at);

  return (
    <div className="panel-header" data-testid="history-session" title={t("history.group.why")}>
      <span className="meta">{dayLabel(earliest.started_at)}</span>
      <span className="meta tabular dim" data-testid="history-session-range">
        {from === to ? from : `${from} - ${to}`}
      </span>
      {/* Mono, because a project and a branch are names somebody's filesystem and
          somebody's repository chose, and they are compared character by character. */}
      <span className="mono meta dim truncate grow" title={name}>
        {name}
      </span>
      <span className="meta tabular dim" style={{ flex: "none" }}>
        {t("history.count.blocks", { n: blocks.length })}
      </span>
    </div>
  );
}

/** The clock a Block's row draws, so the header's times and the rows' agree. */
function clock(started: string): string {
  return new Date(started).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/**
 * Today, Yesterday, or the date.
 *
 * The two words are worth their special case: they are the two days people look for by
 * name, and a reader scanning for "this morning" should not have to compare a date to
 * one they are holding in their head. Anything older is a date, and it carries its year
 * once the year is not this one — a bare "Mar 3" nine months on is a date that could be
 * either of two.
 */
function dayLabel(started: string): string {
  const when = new Date(started);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (when.toDateString() === today.toDateString()) return t("history.group.today");
  if (when.toDateString() === yesterday.toDateString()) return t("history.group.yesterday");
  return when.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: when.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

/**
 * What history holds that a shell's does not.
 *
 * A band at the foot rather than a column beside the list, and closed until it is asked
 * for. It summarises the list above it — the counts, the five slowest, what a note is for
 * — and a summary that takes a third of the surface before anybody has asked a question
 * is a summary competing with its own subject. Nothing is hidden from a keyboard: the
 * disclosure is a button in the tab order and the whole band opens under it.
 *
 * It states plainly when a Block is incomplete, which matters because a truncated output
 * that looks whole is worse than one that says so.
 */
function HistoryDetail() {
  const s = useWorkspace();
  const [open, setOpen] = useState(false);
  const total = s.blocks.length;
  const failed = s.blocks.filter((b) => b.status === "failed" || b.error_count > 0).length;
  const truncated = s.blocks.filter((b) => b.output_truncated).length;
  const withTests = s.blocks.filter((b) => b.tests !== null).length;
  const bytes = s.blocks.reduce((sum, b) => sum + b.output_total, 0);
  const slowest = [...s.blocks]
    .filter((b) => b.duration_ms !== null)
    .sort((a, b) => (b.duration_ms ?? 0) - (a.duration_ms ?? 0))
    .slice(0, 5);

  return (
    <div className="col" style={{ flex: "none", borderTop: "1px solid var(--tervin-line)" }}>
      <button
        className="list-row"
        aria-expanded={open}
        data-testid="history-about"
        title={open ? t("history.about.hide") : t("history.about.show")}
        onClick={() => setOpen((v) => !v)}
      >
        {/* The 10px column `FileExplorer` and the Debug dock reserve for this pair of
            glyphs, for their reason: neither bundled face has ▾ or ▸, so the fallback's
            advance must not be allowed to move the word beside it. */}
        <span className="dim tabular" style={{ width: 10, flex: "none" }} aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
        <span className="label">About these results</span>
      </button>

      {/*
       * `hidden` rather than unmounted, which is a deliberate choice and not laziness.
       * The band is the one place the truncation count is stated, and a browser's own
       * find, an accessibility audit and every test that reads this surface should be
       * able to see that the sentence exists rather than discover that it can be
       * summoned. What `hidden` costs is a few derived numbers computed while nobody is
       * looking, over a list that is at most one page long.
       *
       * A third of the surface at most, so the list it describes stays the larger of the
       * two even wide open; past that this scrolls on its own.
       */}
      <div hidden={!open} style={{ padding: "var(--sp-6)", maxHeight: "33vh", overflow: "auto" }}>
        {total === 0 ? (
          // No route here, deliberately, and it is the one empty state in the product
          // written that way on purpose. This band summarises the list above it, and on
          // an empty History both are drawn at once — so an offer here would put two key
          // caps on one screen for one action, which is the rule this slice enforces
          // broken at the level above the one it is usually broken at. The list owns the
          // route; this says what the summary will hold.
          <div className="empty" data-testid="history-summary-empty">
            Nothing to summarise yet. Once commands have run this counts them, the
            failures among them, how much output was kept, and the five slowest. They
            appear in the list beside this, which says how to get the first one.
          </div>
        ) : (
          <>
            {/* Five key/value pairs, which is what `.fact-list` is: spec 20.9 found the
                shape drawn at three widths in the reference build and pinned one. This
                was a sixth — bare spans in a 130px column — and the width was the
                smaller half of it. `<dt>`/`<dd>` is the markup that tells a screen
                reader the number belongs to the word beside it, and the column test in
                `design/` measures every key this product draws against the one width. */}
            <dl className="fact-list">
              <Stat label={t("history.stat.blocks")} value={String(total)} />
              <Stat
                label={t("history.stat.failures")}
                value={String(failed)}
                tone={failed > 0 ? "amber" : undefined}
              />
              <Stat label={t("history.stat.withTests")} value={String(withTests)} />
              <Stat label={t("history.stat.outputStored")} value={formatBytes(bytes)} />
              {truncated > 0 && (
                <Stat
                  label={t("history.stat.truncated")}
                  value={String(truncated)}
                  tone="amber"
                  hint={t("history.stat.truncated.hint")}
                />
              )}
            </dl>

            {slowest.length > 0 && (
              <div style={{ marginTop: "var(--sp-6)" }}>
                <div className="label" style={{ marginBottom: "var(--sp-2)" }}>
                  Slowest here
                </div>
                {slowest.map((block) => (
                  <div
                    key={block.id}
                    className="row"
                    style={{ gap: "var(--sp-2)", padding: "var(--sp-0) 0" }}
                  >
                    {/* The slowest list is command, duration, and nothing else — so
                        whether the slowest thing that ran also failed was a colour and
                        only a colour. Named for the reason `BlocksPanel`'s row dot is. */}
                    <span
                      className={`dot dot-${toneForStatus(block.status)}`}
                      role="img"
                      aria-label={block.status}
                      title={block.status}
                    />
                    <span className="mono meta truncate grow" title={block.command}>
                      {block.command}
                    </span>
                    <span className="meta tabular">
                      {formatDuration(block.duration_ms ?? 0)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="meta" style={{ marginTop: "var(--sp-6)", textWrap: "pretty" }}>
              {/* The reason this surface exists at all.

                  The `<em>` is drawn as a synthetic oblique: `fonts.css` bundles Plex
                  Sans upright only, and spec 20.10.5 kept it that way rather than
                  adding a fourth file to first paint for three words across the whole
                  product. The stress is load-bearing here — both, not either — so the
                  alternative was dropping the mark, not swapping it. The font test in
                  `design/` holds the record and fails if an italic is ever bundled. */}
              Search runs over command text <em>and</em> output. A shell's history holds
              only what you typed, so the flag that fixed a build six months ago is
              findable here and nowhere else.
              {/* Notes are the one thing here that was never printed, which is why they
                  are named separately from the two that were. */}
              <div style={{ marginTop: "var(--sp-2)" }}>
                {t("history.notes")}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Commands or prompts. Two buttons rather than a dropdown: there are only two. */
function ViewSwitch({
  view,
  onChange,
}: {
  view: View;
  onChange: (view: View) => void;
}) {
  return (
    // `.segmented` rather than the dock's classes, and `base.css` carries the reason at
    // that rule: the dock's selected mark is how the product says which surface you are
    // on, and a second one of those on a surface is a global claim broken locally.
    <div className="segmented" role="tablist">
      {(
        [
          ["commands", t("history.view.commands"), t("history.view.commands.hint")],
          ["prompts", t("history.view.prompts"), t("history.view.prompts.hint")],
        ] as const
      ).map(([id, label, hint]) => (
        <button
          key={id}
          role="tab"
          aria-selected={view === id}
          className="segmented-item"
          title={hint}
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * What prompt history is for, stated where someone will read it.
 *
 * The same band the commands view closes with, for the same reason and with the same
 * disclosure: this is the one thing about the feature that is not self-evident — that a
 * shell cannot do it, and that the two histories are kept on different terms.
 */
function PromptsAbout() {
  const [open, setOpen] = useState(false);
  return (
    <div className="col" style={{ flex: "none", borderTop: "1px solid var(--tervin-line)" }}>
      <button
        className="list-row"
        aria-expanded={open}
        data-testid="prompts-about"
        title={open ? t("history.about.hide") : t("history.about.show")}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="dim tabular" style={{ width: 10, flex: "none" }} aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
        <span className="label">About prompt history</span>
      </button>
      <div
        hidden={!open}
        style={{ padding: "var(--sp-6)", maxHeight: "33vh", overflow: "auto", textWrap: "pretty" }}
      >
        <p style={{ margin: 0, fontSize: "var(--text-body)" }}>
          A shell records what you typed. No agent records what you <em>asked</em> in a
          form you can search.
        </p>
        <p style={{ marginTop: "var(--sp-4)", fontSize: "var(--text-body)" }}>
          Every Thread's prompts and replies are kept here, searchable by their text,
          whichever agent produced them. Reasoning passages are left out: they are long,
          model-specific, and would bury what you wrote under a model's thinking about it.
        </p>
        <div className="meta" style={{ marginTop: "var(--sp-6)" }}>
          {/* "The two histories are kept differently" was the string here, and spec
              20.6 is what made it wrong: `.label` became 10.5px uppercase mono, and a
              thirty-eight character sentence in tracked caps is 271px of text that has
              to be spelled out rather than recognised. The difference it announced is
              in the two lines under it — never deleted against expires — so the label
              names the subject and the sentences carry the fact. */}
          <div className="label" style={{ marginBottom: "var(--sp-2)" }}>
            Retention
          </div>
          <div>
            <strong>Commands</strong> are never deleted. A command and its output are
            small and stay useful for years.
          </div>
          <div style={{ marginTop: "var(--sp-1)" }}>
            <strong>Prompts</strong> expire after a window, thirty days by default,
            because a transcript is large and stops being useful quickly. The control is
            at the bottom of the list.
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * One row of the fact list: a key, and a number that changes under it.
 *
 * The tone goes on a `<span>` inside the `<dd>` rather than on the `<dd>` itself, and
 * that is not a preference — `.fact-list dd` sets a colour and outranks `.tone-amber`
 * (a class and a type against a class alone), so an amber written on the element would
 * be the one thing on this panel that says a number is worth looking at, silently
 * losing to the rule that makes the list a list.
 *
 * `hint` stays a `title` because it is a second sentence about a fact whose label is
 * already on screen — the case `.fact-list`'s own note distinguishes from a tooltip
 * that is the *only* copy of a label.
 */
function Stat({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: string;
  tone?: string;
  hint?: string;
}) {
  return (
    <div title={hint}>
      <dt>{label}</dt>
      <dd>
        <span className={`tabular ${tone ? `tone-${tone}` : ""}`}>{value}</span>
      </dd>
    </div>
  );
}

/**
 * The project name the workspace is currently pointed at.
 *
 * The last component of the open root, which is exactly how `pty_spawn` derives the
 * `project` it writes on every Block, and — since `thread_project` — how `thread_start`
 * derives the one written on every agent event and every Block an agent produced. That
 * second half was not always true: a Thread is normally placed in a worktree of its own,
 * and the project used to be read off the directory it ran in, which is named after the
 * Thread. Everything it recorded was filed under a uuid this filter can never match.
 *
 * Exported so universal search's own "This project" filter asks the same question this
 * one does — two spellings of "the project I am in" would be two filters wearing one
 * name.
 */
export function currentProject(): string | null {
  const root = useWorkspace.getState().environment?.project_root ?? null;
  if (!root) return null;
  const parts = root.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? null;
}
