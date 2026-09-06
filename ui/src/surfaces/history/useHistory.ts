import { useEffect, useMemo, useState } from "react";
import * as api from "../../lib/api";
import { historyDetailPlace, useWorkspace } from "../../lib/store";
import { formatBytes } from "../../components/BlocksPanel";
import type { PillState } from "../../design/glow/Pill";
import { t } from "../../lib/strings";
import { dayLabel, formatClock, formatDuration } from "../../lib/time";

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
// The existing 140 ms pause coalesces typing while keeping the search responsive.
const QUERY_DEBOUNCE_MS = 140;

/**
 * How long a command has to have taken to count as slow, in milliseconds.
 *
 * One second preserves which commands the Slow chip includes. Duration formatting now
 * uses seconds even below this boundary, so display precision no longer defines the cut.
 */
const SLOW_MS = 1000;

/**
 * How many tag chips the control row draws.
 *
 * Six, unchanged from before the redesign: the row also holds a search field, four
 * counted chips, two toggles and the host select, and a vocabulary that grows without
 * bound would push all of them onto a third line. Nothing is unreachable past it : a tag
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
 * both answer "what was I doing" : and in separate views because a search that returns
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
 * `failed` is the predicate `BlocksPanel` draws its own failure narrowing with : a
 * non-zero exit *or* a parsed error : rather than `status === "failed"` alone. That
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

export function useHistory() {
  const s = useWorkspace();
  const [view, setViewState] = useState<View>("commands");
  const [query, setQuery] = useState("");
  const [narrowed, setNarrowed] = useState<ReadonlySet<Narrowing>>(() => new Set());
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [thisProject, setThisProject] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  // A host handed across by the Connections panel's history link, or null. Read as the
  // filter's starting value : the link is a cross-navigation, and a filter kept in local
  // state would otherwise mount empty and show everyone's commands under a click that
  // promised one machine's.
  const [host, setHost] = useState<string | null>(() => useWorkspace.getState().historyHost);
  const [hosts, setHosts] = useState<string[]>([]);

  // Consumed, not merely read: leaving History and coming back should arrive unfiltered
  // rather than resurrecting a choice the user already walked away from.
  //
  // On every arrival rather than only the first, and that is the whole of it. The
  // ⇧⌘O overlay layers over any surface, History included, so the panel's history link
  // is regularly pressed while this component is already mounted : and a mount-only read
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
  // would invite tags nobody uses : and today it comes back empty, because nothing in
  // the interface writes a tag yet: the column, the query and `block_set_tags` are all
  // real, and the control that would call it has not been built. So this row renders
  // nothing on a fresh install, which is the honest rendering of an empty vocabulary and
  // not a filter that has stopped working.
  //
  // A failed read is swallowed, and this is the one place in the sweep where that is
  // the honest choice rather than the lazy one: this effect re-runs on every change in
  // the Block count, so a sentence here would be re-raised by the next command to
  // finish, and the row it would explain is a *narrowing* filter : losing it leaves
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
  // `blockFilter` : so each re-triggered the other. The panel is now purely a renderer
  // and every filter lives here, debounced so typing does not run a query per
  // keystroke. The filter is deliberately built fresh rather than spread from the
  // store: reading `blockFilter` here would reintroduce the feedback edge.
  //
  // The three counted chips are absent from it on purpose : see the note at the top of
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
    }, QUERY_DEBOUNCE_MS);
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
   * Its own predicate, plus every *other* active one : so with `Failed` on, the number on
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

  // Where a row's detail is drawn, and : when it is not zone 4 : which of the three
  // conditions took it. Read here rather than reasoned about here: the panel asks the
  // same function, so the sentence this surface prints and the card the panel draws
  // cannot end up describing two different arrangements.
  const place = historyDetailPlace(s);
  const [aboutOpen, setAboutOpen] = useState(false);

  // Re-read calendar labels on each render, as the old session header did across midnight.
  const groups = sessionGroups(shown);
  const chips = [
    {
      id: "all", label: t("history.filter.all"), count: String(s.blocks.length),
      hint: t("history.filter.all.hint"), selected: narrowed.size === 0,
      onPress: () => setNarrowed(new Set()),
    },
    ...NARROWINGS.map((chip) => ({
      id: chip.id, label: t(chip.label), count: String(countFor(chip)),
      hint: t(chip.hint), selected: narrowed.has(chip.id), onPress: () => toggle(chip.id),
    })),
    {
      id: "bookmarked", label: t("history.filter.bookmarked"), count: undefined,
      hint: t("history.filter.bookmarked.hint"), selected: bookmarkedOnly,
      onPress: () => setBookmarkedOnly((value) => !value),
    },
    {
      id: "project", label: t("history.filter.thisProject"), count: undefined,
      hint: t("history.filter.thisProject.hint"), selected: thisProject,
      onPress: () => setThisProject((value) => !value),
    },
    ...tags.slice(0, TAG_CHIPS).map((name) => ({
      id: `tag:${name}`, label: name, count: undefined,
      hint: t("history.filter.tag", { name }), selected: tag === name,
      onPress: () => setTag((current) => current === name ? null : name),
    })),
  ];
  const hostGroups = [{
    label: t("history.filter.host"),
    rows: [
      { id: "", label: t("history.filter.host.all"), initial: "", colour: "var(--tervin-line)" },
      ...hosts.map((name) => ({ id: name, label: name, initial: "", colour: "var(--tervin-line)" })),
    ],
  }];
  const failed = s.blocks.filter((block) => block.status === "failed" || block.error_count > 0).length;
  const truncated = s.blocks.filter((block) => block.output_truncated).length;
  const facts = [
    { label: t("history.stat.blocks"), value: String(blockCount), className: "tabular", hint: undefined },
    { label: t("history.stat.failures"), value: String(failed), className: failed > 0 ? "tabular tone-amber" : "tabular", hint: undefined },
    { label: t("history.stat.withTests"), value: String(s.blocks.filter((block) => block.tests !== null).length), className: "tabular", hint: undefined },
    { label: t("history.stat.outputStored"), value: formatBytes(s.blocks.reduce((sum, block) => sum + block.output_total, 0)), className: "tabular", hint: undefined },
    ...(truncated > 0 ? [{ label: t("history.stat.truncated"), value: String(truncated), className: "tabular tone-amber", hint: t("history.stat.truncated.hint") }] : []),
  ];
  const slowest = [...s.blocks]
    .filter((block) => block.duration_ms !== null)
    .sort((a, b) => b.duration_ms! - a.duration_ms!)
    .slice(0, SLOWEST_ROWS)
    .map((block) => ({
      id: block.id, command: block.command, duration: formatDuration(block.duration_ms!),
      status: block.status, state: PILL_STATE[block.status],
    }));

  function clearFilters() {
    setQuery("");
    setNarrowed(new Set());
    setBookmarkedOnly(false);
    setThisProject(false);
    setTag(null);
    setHost(null);
  }

  return {
    title: t("history.title"), line: t("history.line"),
    view,
    viewOptions: [
      { id: "commands", label: t("history.view.commands") },
      { id: "prompts", label: t("history.view.prompts") },
    ],
    setView: (id: string) => { if (id === "commands" || id === "prompts") setViewState(id); },
    query, setQuery, searchLabel: t("history.search.label"), searchPlaceholder: t("history.search.placeholder"),
    controlsLabel: t("history.controls.label"), chips,
    host: host ?? "", hostGroups, hostLabel: t("history.filter.host"), hostHint: t("history.filter.host.hint"),
    allHosts: t("history.filter.host.all"), setHost: (id: string) => setHost(id || null),
    hostColumn: hosts.length > 1,
    blocks: shown, groups, filtered, failuresOnly: narrowed.has("failed"),
    count: countLine({ shown: shown.length, matched: blockCount, running: runningCount, filtered }),
    detailNote: place.where === "list" ? t(DETAIL_ELSEWHERE[place.why]) : null,
    selectedId: s.historyBlockId,
    onSelect: place.where === "inspector"
      ? (id: string) => s.setHistoryBlock(id === s.historyBlockId ? null : id)
      : undefined,
    clearFilters,
    aboutOpen, aboutHidden: !aboutOpen, toggleAbout: () => setAboutOpen((open) => !open),
    aboutTitle: aboutOpen ? t("history.about.hide") : t("history.about.show"),
    aboutGlyph: aboutOpen ? "▾" : "▸", summaryEmpty: blockCount === 0,
    facts, slowest, hasSlowest: slowest.length > 0, notes: t("history.notes"),
  };
}

// Five rows preserve the summary's scope without competing with the full list above it.
const SLOWEST_ROWS = 5;
const PILL_STATE: Record<api.BlockStatus, PillState> = {
  running: "running", succeeded: "done", failed: "failed", interrupted: "paused", unknown: "held",
};

/** Contiguous groups preserve chronology when a pane is returned to later. */
function sessionGroups(blocks: readonly api.BlockSummary[]) {
  const groups: { id: string; blockIds: string[]; day: string; range: string; name: string; count: string; hint: string }[] = [];
  // A completed command prepended to this sitting must not remount its existing rows.
  // Occurrences distinguish later returns to the same pane without using a row as the key.
  const occurrences = new Map<string, number>();
  for (let start = 0; start < blocks.length;) {
    const latest = blocks[start]!;
    const key = sessionOf(latest);
    let end = start + 1;
    while (end < blocks.length && sessionOf(blocks[end]!) === key) end += 1;
    const earliest = blocks[end - 1]!;
    const from = formatClock(earliest.started_at);
    const to = formatClock(latest.started_at);
    const occurrence = occurrences.get(key) ?? 0;
    occurrences.set(key, occurrence + 1);
    groups.push({
      id: `${key}\t${occurrence}`,
      blockIds: blocks.slice(start, end).map((block) => block.id),
      day: dayLabel(earliest.started_at), range: from === to ? from : `${from} - ${to}`,
      name: [latest.project, latest.git_branch].filter(Boolean).join(" · ") || t("history.group.noProject"),
      count: t("history.count.blocks", { n: end - start }), hint: t("history.group.why"),
    });
    start = end;
  }
  return groups;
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
 * a machine holding a year of history report that it had never captured a command : an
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
 * deliberate : the heading says when, and two separate sittings are two separate answers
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
 * The project name the workspace is currently pointed at.
 *
 * The last component of the open root, which is exactly how `pty_spawn` derives the
 * `project` it writes on every Block, and : since `thread_project` : how `thread_start`
 * derives the one written on every agent event and every Block an agent produced. That
 * second half was not always true: a Thread is normally placed in a worktree of its own,
 * and the project used to be read off the directory it ran in, which is named after the
 * Thread. Everything it recorded was filed under a uuid this filter can never match.
 *
 * Exported so universal search's own "This project" filter asks the same question this
 * one does : two spellings of "the project I am in" would be two filters wearing one
 * name.
 */
export function currentProject(): string | null {
  const root = useWorkspace.getState().environment?.project_root ?? null;
  if (!root) return null;
  const parts = root.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? null;
}
