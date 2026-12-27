/**
 * Universal search: one query over every store Tervin keeps.
 *
 * The palette is for *doing* and this is for *finding*, which is the distinction spec 17
 * draws and the reason the two are separate overlays rather than two modes of one. The
 * palette's rows are things you can perform right now; these are things that happened —
 * a command run in a pane that is closed, a prompt from a Thread that ended, a file you
 * have not opened yet, a commit somebody made last week. It is not ⌘F either: that
 * searches the buffer in front of you, in the frontend, and this asks the host.
 *
 * An overlay and not a sixth surface. `Surface` and the nav are spec 15's five zones;
 * searching is something you do over the workspace and leave, so it takes the screen,
 * answers, and puts you back where you were.
 *
 * ## Two sources answer as they go
 *
 * Scrollback is searched here, in the renderer, and it has to be: a pane's buffer lives
 * inside its xterm instance and never enters React state or crosses IPC, which is one of
 * the load-bearing invariants rather than an implementation detail. There is no store to
 * ask, so `terminalsearch.ts` walks the panes themselves. Its heading says what separates
 * it from ⌘F: that searches the one pane in front of you, this one searches all of them.
 *
 * The text of the project's files is the host's to read and is not one of `search_all`'s
 * stores: nothing is indexed, so it is a read of the whole tree, with its own command, its
 * results in batches and a Stop. Because rows arrive while others are on screen, what is
 * selected is a row and not a position.
 *
 * ## A fixed order, and never ranked across groups
 *
 * `search_all` answers source by source and says so: a FTS5 rank, a fuzzy path score and
 * a commit date are not comparable numbers, and interleaving them would be a claim about
 * relevance nobody computed. So each source keeps its own heading and its own count, and
 * the arrow keys walk the flat list that produces.
 *
 * The order those groups appear in is this file's — see `GROUP_ORDER` — rather than the
 * order the answer arrived in. With cross-ranking refused, position is the only thing
 * left to scan by, and a group that can change places between two queries cannot be
 * scanned by position.
 *
 * ## What an empty section says
 *
 * Three different facts, and a box that drew them the same way would be telling the user
 * "nothing matched" about a store it never read.
 *
 * - **Unavailable.** The source could not be asked at all — outside a repository there
 *   are no commits, and Tervin keeps no session record to search. The host's own
 *   sentence is printed and the count says "not searched" rather than "0 matches".
 * - **Partial.** The source was searched but not in full: a project index cut short at
 *   its cap, a commit log read only to its bound. Printed whether or not there were
 *   matches, because it qualifies both a zero and a number.
 * - **No match.** Nothing in a store that was fully read. Then the sentence says what
 *   was searched and what would put something there, which is what `docs/DESIGN.md`
 *   asks an empty state for.
 *
 * ## Nothing here sends a Return
 *
 * `CLAUDE.md` is the rule for every picker and it holds here: a Block row types its
 * command at the focused pane's prompt with no Return, a file row types its path, a commit
 * row types `git show`. A line of a file opens that file at the line. A prompt row opens the Thread it belongs to and a scrollback row
 * opens the pane the line is in, scrolled to it — which is opening a place, the other
 * thing a picker may do.
 *
 * Return with nothing selected does nothing at all, and that is deliberately unlike the
 * palette, whose empty state offers to put the query itself on the prompt. The palette is
 * a list of things to do and that offer is the smallest of them; this is a list of things
 * that happened, and "I could not find it" is not a reason to type it at a shell.
 *
 * ## The filters, and what they cannot narrow
 *
 * Spec 17.3 asks for eight: project, branch, host, date, status, agent, tag and content
 * type. Seven of them can be set from this box today. The eighth is **tag**, and it is a
 * declared gap rather than a missing line of code: the filter travels, the host applies
 * it and SQLite narrows on it, but nothing in the shipping interface writes a tag —
 * `block_set_tags` is on the UNWIRED list in `lib/ipc.registered.test.ts` — so the
 * vocabulary is empty on every install and the control that reads it is drawn nowhere.
 * Written here rather than left to be discovered by somebody counting the chips.
 *
 * The interesting half of the work is what happens to a
 * source that cannot answer one. A path in the project index has no branch; a prompt has
 * no exit status; a line of live scrollback has none of the eight. Searching those anyway
 * would list rows under a filter that did not apply to them, and hiding their sections
 * would make the answer look complete — so a source asked a question it cannot answer is
 * reported as *not searched*, with the sentence naming the filter that stood it down.
 * The host decides that for its four sources and writes the sentence; this file decides
 * it for the one source that is not the host's, and says the same kind of thing.
 *
 * Content type is the one filter with no such sentence, because the person who set it is
 * the reason the source is missing. A kind that was not asked for is simply not reported.
 *
 * Two vocabularies deliberately do not come from where you would expect. Branches come
 * from the Blocks, not from `git branch`: the branch somebody comes back looking for is
 * very often the one that was merged and deleted, and a live listing would hide exactly
 * those. Agents come from what has actually run, not from the configured profiles, which
 * is the honesty rule — a runtime that is set up but has never run is a filter with no
 * answer behind it.
 *
 * A control whose every setting shows the same rows is a control that does nothing, so
 * each vocabulary decides for itself whether it is worth a control at all. The thresholds
 * differ and the reason each one differs is written beside it in `Filters`.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { CommandItem } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import * as api from "../lib/api";
import { listPanes } from "../lib/panes";
import { useMasked } from "../lib/cover";
import { t } from "../lib/strings";
import { describeError, tabDisplayTitle, useKeymap, useWorkspace } from "../lib/store";
import { commitHint } from "./CommandPalette";
import { quoteForShell } from "./FileExplorer";
import { currentProject } from "../surfaces/history/useHistory";
import { PathLabel } from "../lib/pathlabel";
import { paneWriteRefusal, writeToPane } from "./TerminalPane";
import { forgetTerminalTexts, revealTerminalHit, searchTerminals, type TerminalAnswer } from "./terminalsearch";

/**
 * How long the box waits after a keystroke before asking the host.
 *
 * The same 140ms the History surface and the prompt search use, rather than the palette's
 * 60ms, and the difference is what the two queries cost. The palette's per-keystroke read
 * is one fuzzy rank over the file index; this is four stores in one pass — two FTS5
 * queries, that same rank, and a `git log` of up to five hundred commits — so a keystroke
 * here buys considerably more work than a keystroke there.
 */
const DEBOUNCE_MS = 140;

/**
 * Most hits any one source may contribute.
 *
 * Per source rather than overall, which is the host's own parameter: one noisy store
 * cannot then crowd the others out of the answer. Twenty is a section somebody scrolls
 * rather than skips, and four of them is already more than a screen. The host clamps at
 * two hundred; a query that wants more of one kind wants a filter, which is 17.3.
 */
const PER_SOURCE_LIMIT = 20;

/**
 * Most lines any one pane may put in the Scrollback group.
 *
 * Five rather than the twenty a host source gets, because this group is divided between
 * panes and the host's are not: six open panes at twenty apiece would be a hundred and
 * twenty rows of one source stacked above four sources of twenty, and the pane that
 * happened to be printing a build log would be nearly all of them. Five is enough to show
 * that a pane holds the thing and few enough that every pane holding it still appears.
 *
 * Exported for the test that asserts a noisy pane cannot crowd a quiet one out, so the
 * claim is checked against the bound rather than against a number written twice.
 */
export const SCROLLBACK_ROWS_PER_PANE = 5;

/** The same when Scrollback is the only kind asked for, and nothing else needs the room. */
const SCROLLBACK_ROWS_ALONE = 100;

/** Most lines of files when that is the only kind asked for: `MAX_HITS` in `file-index/src/grep.rs`. */
const TEXT_ROWS_ALONE = 500;

/**
 * The kinds of thing this box searches, which is the spec's "content type" filter.
 *
 * `text` is in the list and is not one of `search_all`'s sources; see the header. Nor is
 * `scrollback`: it is scanned in this
 * process, because a pane's buffer never leaves its xterm instance. A control that named
 * the four host sources and left it out would be a filter that says "only Blocks" and
 * still draws lines of terminal output above them.
 *
 * `sessions` is deliberately absent. It is a declared absence rather than a source —
 * offering it would be a control that can only ever produce the sentence saying why there
 * is nothing behind it.
 */
const CONTENT_KINDS = ["scrollback", "blocks", "prompts", "files", "text", "commits"] as const;

type ContentKind = (typeof CONTENT_KINDS)[number];

/** What each content-type chip says, and what it promises. */
const CONTENT_LABELS: Record<ContentKind, [string, string]> = {
  scrollback: [t("search.kind.scrollback"), t("search.kind.scrollback.hint")],
  blocks: [t("search.kind.blocks"), t("search.kind.blocks.hint")],
  prompts: [t("search.kind.prompts"), t("search.kind.prompts.hint")],
  files: [t("search.kind.files"), t("search.kind.files.hint")],
  text: [t("search.kind.text"), t("search.kind.text.hint")],
  commits: [t("search.kind.commits"), t("search.kind.commits.hint")],
};

/**
 * How far back a date filter reaches, as a whole number of days.
 *
 * Words rather than a calendar, and the same argument History makes for having no date
 * picker: the question is "recently", and two clicks through a month grid is a worse way
 * to say it than one word. Days rather than calendar boundaries, so "the past week" means
 * the last seven days wherever the week is thought to start.
 */
const WITHIN: { id: string; label: string; days: number | null }[] = [
  { id: "any", label: "Any time", days: null },
  { id: "day", label: "Past day", days: 1 },
  { id: "week", label: "Past week", days: 7 },
  { id: "month", label: "Past month", days: 30 },
];

/**
 * The eight filters as this box holds them.
 *
 * Booleans where the control is a chip and a value where it is a list, which is the shape
 * the controls take rather than the shape the host's request takes — `toRequest` is the
 * one place the two are converted, so a chip cannot come to mean something the host was
 * never sent.
 */
interface FilterState {
  /** The spec's project filter, as the only project this workspace can name. */
  thisProject: boolean;
  failed: boolean;
  errors: boolean;
  branch: string | null;
  agent: string | null;
  host: string | null;
  tag: string | null;
  /** An id from [`WITHIN`]. */
  within: string;
  /** Empty means every kind, which is what an untouched control should mean. */
  kinds: ContentKind[];
}

const NO_FILTERS: FilterState = {
  thisProject: false,
  failed: false,
  errors: false,
  branch: null,
  agent: null,
  host: null,
  tag: null,
  within: "any",
  kinds: [],
};

/**
 * How the two sources that read text themselves compare it.
 *
 * Apart from the filters because they narrow nothing: the stores behind `search_all` can do
 * neither, so with one of these on they are not asked, and the box says so.
 */
interface Modes {
  caseSensitive: boolean;
  regex: boolean;
}

/** The vocabularies the list controls are built from, read once when the box opens. */
interface Vocabularies {
  branches: string[];
  agents: string[];
  hosts: string[];
  tags: string[];
  /**
   * Which of the four could not be read, and why — or null when all four answered.
   *
   * Carried rather than collapsed into an empty list, for the reason the whole of this
   * file exists: a vocabulary with nothing in it and a vocabulary nothing could ask are
   * different facts, and both draw as no control. Without this, a locked database took
   * the Branch and Agent filters off the screen while the Blocks group went on
   * reporting matches, so nothing said a store had gone unread.
   */
  unread: string | null;
}

const NO_VOCABULARY: Vocabularies = {
  branches: [],
  agents: [],
  hosts: [],
  tags: [],
  unread: null,
};

/**
 * What the box says about a vocabulary it could not read.
 *
 * Names the controls rather than the calls, because the control is what is missing from
 * the screen, and gives the host's own reason rather than a general failure — a locked
 * database and a schema error want different things done about them. Distinct reasons
 * only: four calls into one store fail with one message, and printing it four times
 * would read as four separate faults.
 */
function vocabularyUnread(failed: { control: string; reason: string }[]): string | null {
  if (failed.length === 0) return null;
  const controls = failed.map((f) => f.control);
  const last = controls.pop();
  const named = controls.length > 0 ? `${controls.join(", ")} and ${last}` : last;
  // Punctuated here because the reason is the store's own text and arrives either way —
  // `CommandError`'s messages end in a stop, a thrown `TypeError`'s does not, and the
  // sentence after this one runs straight into it.
  const stopped = (reason: string) =>
    /[.!?]$/.test(reason.trim()) ? reason.trim() : `${reason.trim()}.`;
  const reasons = [...new Set(failed.map((f) => stopped(f.reason)))].join(" ");
  return (
    `The ${named} filter${failed.length === 1 ? "" : "s"} could not be built: ${reasons} ` +
    `${failed.length === 1 ? "It is" : "They are"} missing here because a read failed, ` +
    `not because there is nothing to choose from.`
  );
}

/**
 * Whether anything is set that narrows *which* results come back, as opposed to which
 * kinds are asked for.
 *
 * The distinction matters to exactly one caller and it is not cosmetic: content type
 * decides whether a source is asked, and every other filter decides whether a source that
 * cannot answer it has to stand down.
 */
function isNarrowed(f: FilterState): boolean {
  return (
    f.thisProject ||
    f.failed ||
    f.errors ||
    f.branch !== null ||
    f.agent !== null ||
    f.host !== null ||
    f.tag !== null ||
    f.within !== "any"
  );
}

/** The filters as the host takes them, with the date window resolved against now. */
function toRequest(f: FilterState): api.SearchFilters {
  const days = WITHIN.find((w) => w.id === f.within)?.days ?? null;
  return {
    project: f.thisProject ? currentProject() : null,
    branch: f.branch,
    host: f.host,
    agent: f.agent,
    since: days === null ? null : new Date(Date.now() - days * 86_400_000).toISOString(),
    until: null,
    statuses: f.failed ? ["failed"] : [],
    tags: f.tag ? [f.tag] : [],
    errors_only: f.errors,
    // Scrollback and text are not `search_all`'s to search, so they never travel. An
    // explicit selection of those alone means it is not asked at all — see the effect.
    kinds: f.kinds.filter((k): k is Exclude<ContentKind, "scrollback" | "text"> => k !== "scrollback" && k !== "text"),
  };
}

/** What one section of the results is, before the host has answered anything. */
interface Section {
  /** The heading, which is the kind every row under it is. */
  heading: string;
  /** Which hits belong under it, or null for a source that never produces one. */
  kind: api.SearchHit["kind"] | null;
  /** What was searched, and what would put something here. */
  empty: (query: string) => string;
  /**
   * Whether this source is unavailable by construction rather than by circumstance.
   *
   * Commits are unavailable outside a repository and available inside one; Sessions has
   * no store behind it on any machine, and never will until one is built. Both arrive
   * from the host as an `unavailable` sentence, and drawn identically the second reads
   * as the first — as something the user could put right by opening the right folder.
   *
   * So the permanent one carries a clause the host does not write, and the clause says
   * the thing a count cannot: this is not the same answer as "nothing matched". It is
   * `true` on exactly the sections whose {@link kind} is null *in this table* — a source
   * a newer host reports and this build has never heard of is also drawn with no rows,
   * and it is not permanent, it is unknown.
   */
  permanent?: boolean;
}

/**
 * The five sources, by the name the host reports each under.
 *
 * Keyed rather than ordered, and the order is `GROUP_ORDER`'s: what a source *is* and
 * where it is drawn are two different decisions, and a table that carried both would make
 * adding a source and moving one the same edit. `hits` arriving in the host's order costs
 * nothing here — a section takes its rows by `kind`, so nothing reads the sequence.
 */
const SECTIONS: Record<api.SearchSource, Section> = {
  blocks: {
    heading: "Blocks",
    kind: "block",
    // The sentence History already gives for the same absence, because it is the same
    // absence: a workspace with no Blocks in it has a shell that is not reporting, and
    // saying "no matches" to somebody in that state answers the wrong question.
    // How the hook gets there — injected per pane — is the mechanism rather than the way
    // out, and the way out is the half an empty state owes the reader.
    empty: (query) =>
      `No Block matches “${query}”. Blocks need shell integration: run a command in a ` +
      `terminal and its text, its output and its exit code are searchable here.`,
  },
  prompts: {
    heading: "Prompts",
    kind: "prompt",
    // The exclusion is named rather than left to be discovered. Somebody searching for a
    // phrase they remember an agent producing, and not finding it, is owed the reason.
    empty: (query) =>
      `No prompt or reply matches “${query}”. An agent's reasoning is deliberately left ` +
      `out of the index, so a phrase that appeared only there is not findable.`,
  },
  files: {
    heading: "Files",
    kind: "file",
    empty: (query) =>
      `No file matches “${query}”. The index walks the open project and honours ` +
      `.gitignore, so a file outside the project root, or one git ignores, is not ` +
      `searched.`,
  },
  commits: {
    heading: "Commits",
    kind: "commit",
    empty: (query) =>
      `No commit matches “${query}”. Subjects, author names and the start of a sha are ` +
      `searched, over this repository's recent history.`,
  },
  sessions: {
    heading: "Sessions",
    // No hit variant, and none is coming: the source exists to report why it cannot
    // answer. See `SearchSource` in `lib/api.ts`.
    kind: null,
    permanent: true,
    // Never drawn while the host declares this source unavailable, which it does on
    // every query. Written anyway rather than left blank, so a build where sessions
    // start answering shows a sentence instead of an empty box.
    empty: (query) => `No session matches “${query}”.`,
  },
};

/** One drawn result: what it says, and what activating it does. */
interface Row {
  key: string;
  /** Position in the flat list the arrow keys walk. */
  index: number;
  label: string;
  /** A command, a path or a sha is mono; a prompt and a commit subject are prose. */
  mono: boolean;
  hint: string | null;
  /** A file and a line, drawn in the hint's place: its directory gives way before its name. */
  place?: string;
  /** `false` is a refusal the row has already said, and the box stays open for it. */
  activate: () => boolean | void;
}

/**
 * The order the groups are drawn in, decided here and never by what came back.
 *
 * The redesign's rule for this box is one line: a fixed group order, never cross-ranked.
 * The second half has always held — see the header — and the first did not: the sections
 * were drawn in the order `SearchResults.sources` happened to list them, which is the
 * host's ordering of its own work rather than a reading order anybody chose. A box whose
 * groups can change places between two queries cannot be scanned by position, and
 * position is the only thing left to scan by once ranking across groups is refused.
 *
 * The order is the one the reference draws: what ran, then what was asked, then the two
 * stores that are about the repository rather than about the session, then the panes on
 * screen, then the group that is permanently unavailable. `scrollback` moved out of first
 * place to get here. It answers before the round trip does, which is why it was first,
 * but that is an argument about *when* it can be drawn and this is a decision about
 * *where* — and drawn first it took the top of the box, above the Blocks the same query
 * finds, for the one source whose rows are all from panes already in front of you.
 *
 * `sessions` last and stated rather than omitted: it is the group that reports why it
 * cannot answer, and a permanent absence read at the foot of the list is a fact about the
 * product. See `Section.permanent`.
 *
 * A source the host reports and this table does not name is drawn after all six, in the
 * host's own order — the host being newer than this interface is not a reason to hide
 * what it found.
 */
const GROUP_ORDER: readonly (api.SearchSource | "scrollback" | "text")[] = [
  "blocks",
  "prompts",
  "files",
  "text",
  "commits",
  "scrollback",
  "sessions",
];

/**
 * One section as it is drawn.
 *
 * A local shape rather than a `SourceReport` with rows beside it, because the Scrollback
 * group is not one of the host's sources and casting it into one would be this interface
 * claiming the host said something it never said.
 */
interface DrawnSection {
  /** The name in the test ids, and the key. The host's own for a host source. */
  source: string;
  heading: string;
  /** What the source found, which is its own count and not the number of rows drawn. */
  matches: number;
  /** True when that count is the number asked for rather than the number there are. */
  atLimit: boolean;
  unavailable: string | null;
  /** The source is still being read, so its count is not final. */
  running?: boolean;
  /** See {@link Section.permanent}. Never true for the Scrollback group, which is real. */
  permanent: boolean;
  partial: string | null;
  empty: (query: string) => string;
  rows: Row[];
}

/**
 * What a scan of the panes came back with.
 *
 * The pane count is carried beside the hits because an empty list means two different
 * things — every pane was read and none matched, or there was no pane to read — and a
 * group that drew them the same way would be reporting an absence in something nothing
 * looked at.
 */
interface ScrollbackAnswer extends TerminalAnswer {
  perPane: number;
  running: boolean;
  /** Somebody pressed Stop before every pane was read. */
  stopped: boolean;
  /**
   * Why the panes were not read, when they were not.
   *
   * The same field the host puts on its own reports, filled by this file for the one
   * source the host has no part in. A line of terminal output carries no branch, no exit
   * status and no agent, so any narrowing filter stands this source down — and it says
   * which one, rather than quietly returning nothing and reading as "no match".
   */
  unavailable: string | null;
}

const NO_PANES: ScrollbackAnswer = {
  hits: [],
  open: 0,
  panes: 0,
  secret: 0,
  inPart: 0,
  perPane: 0,
  running: false,
  stopped: false,
  unavailable: null,
};

/** What the search of the project's files has said so far. */
interface TextAnswer {
  root: string;
  /** Files read so far. */
  files: number;
  hits: api.TextHit[];
  /** Null while it runs. */
  report: api.TextReport | null;
  /** Why it was not searched: a filter, a pattern that does not parse, or a failed call. */
  unavailable: string | null;
}

const NO_TEXT: TextAnswer = { root: "", files: 0, hits: [], report: null, unavailable: null };

export function UniversalSearch() {
  const s = useWorkspace();
  const keymap = useKeymap();
  const findChord = keymap.keysFor("search.open");
  /**
   * This box's own chord, drawn in the header.
   *
   * Read from the keymap for `findChord`'s reason and not written here: a user who moved
   * ⇧⌘F would be reading an instruction to press a key that opens nothing. Null when it
   * has been unbound, and then the slot is empty rather than filled with a default.
   */
  const ownChord = keymap.keysFor("search.everywhere");
  const [query, setQuery] = useState("");
  /** The selected row's key, or null for the first row: rows arrive above and below it. */
  const [chosen, setChosen] = useState<string | null>(null);
  const [filters, setFilters] = useState<FilterState>(NO_FILTERS);
  const [modes, setModes] = useState<Modes>({ caseSensitive: false, regex: false });
  const [vocabulary, setVocabulary] = useState<Vocabularies>(NO_VOCABULARY);
  const [results, setResults] = useState<api.SearchResults | null>(null);
  const [scrollback, setScrollback] = useState<ScrollbackAnswer | null>(null);
  const [text, setText] = useState<TextAnswer | null>(null);
  /** Ends what is still running for the query on screen, keeping what it found. */
  const stop = useRef(() => {});
  const [failure, setFailure] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  /**
   * How far the box is with the query in it. `waiting`: every row is still the last query's.
   * `asked`: the files' and the terminals' are this one's. `answered`: the host's stores' too.
   */
  const [phase, setPhase] = useState<"waiting" | "asked" | "answered">("waiting");
  // The host answers for the project that is open, so another one is another question.
  const project = s.environment?.project_root;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    return forgetTerminalTexts;
  }, []);

  // Once when the box opens, never per keystroke: these are four `SELECT DISTINCT`s and
  // the answer cannot change while a modal has the keyboard.
  //
  // `allSettled` rather than `all`, and the failures are kept rather than turned into
  // empty lists. One store that cannot answer must not stand the other three down, and a
  // control that could not be built must not be drawn as a control there was nothing to
  // build — that is the same claim the sections below make about a source that could not
  // be searched, one row of the interface higher up.
  useEffect(() => {
    let cancelled = false;
    const controls = ["Branch", "Agent", "Host", "Tag"];
    void Promise.allSettled([
      api.blockBranchesAll(),
      api.blockAgentsAll(),
      api.blockHostsAll(),
      api.blockTagsAll(),
    ]).then((settled) => {
      if (cancelled) return;
      const read = settled.map((r) => (r.status === "fulfilled" ? r.value : []));
      const failed = settled.flatMap((r, i) =>
        r.status === "rejected"
          ? [{ control: controls[i]!, reason: describeError(r.reason) }]
          : [],
      );
      setVocabulary({
        branches: read[0]!,
        agents: read[1]!,
        hosts: read[2]!,
        tags: read[3]!,
        unread: vocabularyUnread(failed),
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // One query per pause in typing, and none at all for an empty box: the host reads an
  // empty query as "no request" and answers every source with nothing, so asking would
  // be a round trip whose answer is five empty sections claiming a search happened.
  useEffect(() => {
    const wantedText = query.trim();
    setChosen(null);
    setPhase("waiting");
    if (!wantedText) {
      setResults(null);
      setScrollback(null);
      setText(null);
      setFailure(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    let cancelled = false;
    let halted = false;
    let stopText = () => {};
    stop.current = () => {
      halted = true;
      stopText();
      forgetTerminalTexts();
    };
    const handle = setTimeout(() => {
      setPhase("asked");
      const request = toRequest(filters);
      const wanted = (kind: ContentKind) => filters.kinds.length === 0 || filters.kinds.includes(kind);
      const alone = (kind: ContentKind) => filters.kinds.length === 1 && wanted(kind);

      // On the same pause as the host query rather than on every keystroke: the scan walks
      // every row of every open pane, which is not work to repeat per character even though
      // it gives way to typing.
      //
      // A narrowing filter stands this source down without reading a single pane. A line
      // of terminal output has no branch, no exit status and no agent, so scanning anyway
      // would put rows under a filter that says nothing about them.
      const noPanes = isNarrowed(filters)
        ? cannotAnswer("search.scrollback.filtered", filters)
        : modes.regex
          ? t("search.scrollback.regex", { find: findSentence(findChord) })
          : null;
      const panes = !wanted("scrollback")
        ? Promise.resolve(setScrollback(null))
        : noPanes !== null
          ? Promise.resolve(setScrollback({ ...NO_PANES, unavailable: noPanes }))
          : searchPanes(alone("scrollback") ? SCROLLBACK_ROWS_ALONE : SCROLLBACK_ROWS_PER_PANE);

      function searchPanes(perPane: number): Promise<void> {
        const tell = (answer: TerminalAnswer, running: boolean) => {
          if (!cancelled) setScrollback({ ...answer, perPane, running, stopped: halted, unavailable: null });
        };
        return searchTerminals(
          wantedText,
          { caseSensitive: modes.caseSensitive, perPane, stopped: () => cancelled || halted },
          (answer) => tell(answer, true),
        ).then(
          (answer) => tell(answer, false),
          (error) => {
            if (!cancelled) setScrollback({ ...NO_PANES, unavailable: describeError(error) });
          },
        );
      }

      // The open project is all this source has, so a filter naming it is one it answers.
      const noText = isNarrowed({ ...filters, thisProject: false })
        ? cannotAnswer("search.text.filtered", { ...filters, thisProject: false })
        : null;
      if (!wanted("text")) setText(null);
      else if (noText !== null) setText({ ...NO_TEXT, unavailable: noText });
      else {
        const tell = (next: (was: TextAnswer) => TextAnswer) => {
          if (!cancelled) setText((was) => next(was ?? NO_TEXT));
        };
        tell(() => NO_TEXT);
        const run = api.textSearch(
          wantedText,
          { ...modes, limit: alone("text") ? TEXT_ROWS_ALONE : PER_SOURCE_LIMIT },
          ({ root, files, hits }) => tell((was) => ({ ...was, root, files, hits: [...was.hits, ...hits] })),
        );
        stopText = run.stop;
        run.done.then(
          (report) => tell((was) => ({ ...was, report })),
          (error) => tell((was) => ({ ...was, unavailable: describeError(error) })),
        );
      }

      // Nothing to ask the host's stores when the only kinds wanted are ones they do not
      // hold. Skipped rather than sent, because an empty `kinds` means "all of them" on the
      // wire and sending one would search everything the user just excluded. Nor under a
      // mode none of them has: the note above the groups says so.
      const noStore = request.kinds?.length === 0 && filters.kinds.length > 0;
      const stores =
        noStore || modes.regex || modes.caseSensitive
          ? Promise.resolve().then(() => {
              if (cancelled) return;
              setResults(null);
              setFailure(null);
            })
          : api
              .searchAll(wantedText, PER_SOURCE_LIMIT, request)
              .then((next) => {
                if (cancelled) return;
                setResults(next);
                setFailure(null);
              })
              .catch((error) => {
                if (cancelled) return;
                // The whole call failed, which is not the same as a source that could not
                // answer — those arrive inside a successful result and are drawn per section.
                // Said rather than swallowed: this box has room for the reason, unlike the
                // palette's one line per row.
                setResults(null);
                setFailure(describeError(error));
              });
      void stores.then(() => {
        if (!cancelled) setPhase("answered");
      });
      void Promise.all([panes, stores]).then(() => {
        if (!cancelled) setSearching(false);
      });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(handle);
      stopText();
    };
  }, [query, filters, modes, findChord, project]);

  const view = useMemo(() => {
    const sections: DrawnSection[] = [];
    const rows: Row[] = [];
    /** The pane every row that fills one fills: the focused pane of the active tab. */
    const focusedPane = (): string | null =>
      s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;
    /**
     * Put a command line on the focused pane's prompt, with no Return.
     *
     * No newline is written here, ever. The surface switches to the pane because a line
     * typed into a pane nobody is looking at cannot be read before Return is pressed,
     * and reading it first is the whole of what "fills and does not run" is worth. After
     * the write and only on success: switching first showed an empty prompt as the place
     * a refused text had gone.
     */
    const fill = (command: string): boolean => {
      const pane = focusedPane();
      if (pane === null) {
        s.pushNotice(`There is no focused pane to put “${command}” in.`);
        return false;
      }
      const wrote = writeToPane(pane, command);
      if (wrote !== "written") {
        s.pushNotice(paneWriteRefusal(wrote, t("app.notice.noShellForText")));
        return false;
      }
      s.setSurface("terminal");
      return true;
    };

    // The one group this process answers itself rather than asking the host for. Written
    // as a closure so it can be called from the one loop below that decides the order:
    // `index` is the flat position the arrow keys walk, so rows have to be pushed in the
    // order their sections are drawn, and a group built outside that loop could not be.
    const pushScrollback = () => {
      if (scrollback === null) return;
      const drawn: Row[] = scrollback.hits.map((hit, i) => ({
        // A pane and a place is unique: one row is drawn per line, not per match in it.
        key: `scrollback.${hit.paneId}.${hit.at.kind === "card" ? hit.at.key : "grid"}.${hit.at.line}`,
        index: rows.length + i,
        label: hit.text,
        mono: true,
        hint: whereIs(hit.paneId, s),
        activate: () => {
          // Opening a place, not running anything. `setActivePane` selects the tab
          // holding the pane as well, so a line found in a tab nobody is looking at
          // brings that tab forward — and the scroll goes last, after the pane it moves
          // is the one on screen.
          s.setSurface("terminal");
          s.setActivePane(hit.paneId);
          // Closed, or printed past, between the search and the click. Said, rather than a
          // row that did nothing when it was pressed.
          const came = revealTerminalHit(hit);
          if (came !== "shown") s.pushNotice(t(`search.scrollback.${came}`));
        },
      }));
      rows.push(...drawn);
      sections.push({
        source: "scrollback",
        // The heading carries the scope, because that is the whole difference between
        // this group and ⌘F, and a reader who does not know it will assume the smaller
        // of the two.
        heading: t("search.scrollback.heading"),
        matches: scrollback.hits.length,
        // The bound here is per pane, and it is stated in `partial` below rather than
        // squeezed into a count that would then be describing something else.
        atLimit: false,
        // A filter it cannot answer takes precedence over having no panes: the panes were
        // never going to be read, so saying they are missing would name the wrong reason.
        unavailable:
          scrollback.unavailable ??
          (scrollback.open === 0 ? t("search.scrollback.none") : null),
        running: scrollback.running,
        // Never permanent: every reason this group has nothing is a reason that goes
        // away — open a pane, or clear the filter it cannot answer.
        permanent: false,
        partial:
          scrollback.unavailable !== null || scrollback.open === 0
            ? null
            : scrollbackBound(scrollback, findChord),
        empty: (query) => t(scrollback.running ? "search.text.none.yet" : "search.scrollback.empty", { query }),
        rows: drawn,
      });
    };

    // The other one that is not a store of the host's: lines of the project's files.
    const pushText = () => {
      if (text === null) return;
      const drawn: Row[] = text.hits.map((hit, i) => ({
        key: `text.${hit.path}.${hit.line}`,
        index: rows.length + i,
        label: hit.text,
        mono: true,
        hint: null,
        place: `${hit.path}:${hit.line}`,
        activate: () => s.setMarkdownFile(`${text.root.replace(/\/+$/, "")}/${hit.path}`, hit.line),
      }));
      rows.push(...drawn);
      const running = text.report === null && text.unavailable === null;
      sections.push({
        source: "text",
        heading: t("search.text.heading"),
        matches: text.hits.length,
        atLimit: text.report?.stopped === "matches",
        unavailable: text.unavailable,
        running,
        permanent: false,
        partial: text.unavailable === null ? textBound(text) : null,
        empty: (query) => (running ? t("search.text.none.yet") : t("search.text.none", { query })),
        rows: drawn,
      });
    };

    const pushHostSource = (report: api.SourceReport) => {
      // A source this build has no section for is named rather than dropped: the host is
      // then newer than the interface, and a silently missing section is how a search
      // comes to look complete while answering with part of itself.
      const known: Section | undefined = SECTIONS[report.source];
      const section: Section = known ?? {
        heading: report.source,
        kind: null,
        empty: () =>
          `This build does not know what the “${report.source}” source searches, so it ` +
          `cannot say what would match here. The host is newer than this interface.`,
      };
      const hits = section.kind
        ? (results?.hits ?? []).filter((hit) => hit.kind === section.kind)
        : [];
      const drawn: Row[] = hits.map((hit, i) => {
        const row = rowFor(hit, fill, s);
        return { ...row, index: rows.length + i };
      });
      rows.push(...drawn);
      sections.push({
        source: report.source,
        heading: section.heading,
        matches: report.matches,
        atLimit: report.matches >= PER_SOURCE_LIMIT,
        unavailable: report.unavailable,
        // From the table this build ships, so a source the host invented after this
        // build was compiled is drawn as unknown rather than as permanently absent.
        permanent: known?.permanent === true,
        partial: report.partial,
        empty: section.empty,
        rows: drawn,
      });
    };

    // The order is `GROUP_ORDER`'s, and what the host sent is only consulted for whether a
    // group is there at all. A source reported twice would be drawn once, which is the
    // right answer to a host contradicting itself and is why the map is keyed rather than
    // filtered.
    const reports = results?.sources ?? [];
    const unplaced = new Map(reports.map((report) => [report.source, report]));
    for (const source of GROUP_ORDER) {
      if (source === "scrollback") {
        pushScrollback();
        continue;
      }
      if (source === "text") {
        pushText();
        continue;
      }
      const report = unplaced.get(source);
      if (report) {
        unplaced.delete(source);
        pushHostSource(report);
      }
    }
    // Whatever is left is a source this build has never heard of. Drawn after the six it
    // knows, in the host's own order, with the sentence `pushHostSource` writes for it.
    for (const report of reports) {
      if (unplaced.has(report.source)) pushHostSource(report);
    }
    return { sections, rows };
  }, [results, scrollback, text, findChord, s]);
  const index = Math.max(0, view.rows.findIndex((row) => row.key === chosen));
  // Not while it waits: what runs then is the last query's, and it has been stopped.
  const running =
    phase !== "waiting" &&
    (scrollback?.running === true || (text !== null && text.report === null && text.unavailable === null));
  const choose = (at: number) => setChosen(view.rows[Math.max(0, Math.min(at, view.rows.length - 1))]?.key ?? null);

  // Hold on to the row that Enter would take, once Enter takes one: rows still arrive above it.
  useEffect(() => {
    const first = view.rows[0];
    // Only while nothing is chosen: an arrow key pressed before this runs has chosen already.
    if (phase === "answered" && chosen === null && first) setChosen((now) => now ?? first.key);
  }, [phase, chosen, view.rows]);

  // Keeps the selected row on screen when the list is longer than the box, which it very
  // often is: five sources at `PER_SOURCE_LIMIT` apiece, plus `SCROLLBACK_ROWS_PER_PANE`
  // per open pane, inside 72vh. Without it ArrowDown walked the selection past the fold
  // and Return activated a row nobody had read — which is the whole of what "fills the
  // pane and does not run it" is worth. The same guard `CompletionMenu` uses for the
  // same effect: jsdom implements no `scrollIntoView` at all.
  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [index, view.rows.length]);

  const close = () => s.setUniversalSearch(false);

  /**
   * Do what a row offers, and close: the box has answered the question it was open for.
   * Not over a refusal, which the row has said and which leaves the question open.
   */
  function activate(row: Row) {
    if (row.activate() === false) return;
    close();
  }

  /**
   * Take the selected row, or do nothing.
   *
   * Nothing rather than a fallback: with no row selected there is nothing this box knows
   * enough about to act on, and the palette's offer to type the query at a prompt belongs
   * to the palette. See the header. And nothing until the rows are this query's: Enter
   * straight after typing would otherwise open, or put at a prompt, what the last one found.
   */
  function activateSelected() {
    if (phase !== "answered") return;
    const row = view.rows[index];
    if (row) activate(row);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        data-testid="universal-search-dialog"
        aria-label={t("search.label")}
        // Said outright, as the palette does: `lib/focustrap.ts` finds the dialog by it.
        aria-modal="true"
        showCloseButton={false}
        // The query field takes the keyboard when the dialog opens, rather than the dialog itself.
        initialFocus={inputRef}
        // The redesign's 780 and 76vh: six groups, each with a heading, a count and up to
        // twenty rows, is the tallest overlay in the product.
        className="top-[12vh] flex max-h-[76vh] w-[780px] max-w-[94vw] translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-[94vw]"
      >
        <div className="flex h-12 flex-none items-center gap-2.5 border-b px-3.5">
          <SearchIcon aria-hidden className="size-4 shrink-0 text-primary" />
          <input
            ref={inputRef}
            data-testid="universal-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              // Escape is deliberately absent: `App`'s window handler answers it in capture
              // and consumes it, so a branch here would never be reached.
              if (e.key === "ArrowDown") {
                e.preventDefault();
                choose(index + 1);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                choose(index - 1);
              } else if (e.key === "Enter") {
                e.preventDefault();
                activateSelected();
              }
            }}
            placeholder={t("search.placeholder")}
            aria-label={t("search.label")}
            spellCheck={false}
            className="min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-[15px] text-foreground outline-hidden placeholder:text-muted-foreground"
          />
          {(["caseSensitive", "regex"] as const).map((mode) => (
            <Button
              key={mode}
              data-testid={`universal-search-mode-${mode}`}
              variant="outline"
              size="xs"
              aria-pressed={modes[mode]}
              aria-label={t(mode === "regex" ? "search.mode.regex" : "search.mode.case")}
              title={t(mode === "regex" ? "search.mode.regex.hint" : "search.mode.case.hint")}
              onClick={() => setModes((was) => ({ ...was, [mode]: !was[mode] }))}
              className={cn(modes[mode] && "border-primary text-primary")}
            >
              {mode === "regex" ? ".*" : "Aa"}
            </Button>
          ))}
          {ownChord && <Kbd>{ownChord}</Kbd>}
        </div>

        <Filters
          state={filters}
          onChange={setFilters}
          vocabulary={vocabulary}
          project={currentProject()}
        />

        <div className="min-h-0 flex-1 overflow-auto">
          {/* Said with no group on screen as well: with only Blocks chosen, this is why. */}
          {(modes.regex || modes.caseSensitive) && (
            <div className={NOTE} data-testid="universal-search-modes">
              {t("search.mode.stores")}
            </div>
          )}
          {view.sections.length === 0 ? (
            // What is searched, and nothing about what the box will do afterwards. A group
            // that could not be asked prints the reason under its own heading, and a source
            // a filter stood down names that filter.
            <div data-slot="empty" className={NOTE}>
              Type to search what the open panes are holding, the commands you have run,
              the prompts and replies of every Thread, the names and the text of the files in
              this project, and this repository's commits.
            </div>
          ) : (
            <>
              {/* Above the groups rather than instead of them: the panes are searched in
                  this process and answer whether or not the host does, and a box that
                  hid their group on a failed round trip would be throwing away the one
                  answer it still had. What the failure cost is named, so a Scrollback
                  group standing alone is not read as a complete search. */}
              {failure !== null && (
                <div data-slot="empty" className={NOTE} data-testid="universal-search-failure">
                  {failure} Blocks, prompts, file names and commits were not searched.
                </div>
              )}
              {view.sections.map((section) => (
                <Group
                  key={section.source}
                  section={section}
                  query={query.trim()}
                  index={index}
                  selectedRef={selectedRef}
                  onHover={choose}
                  onActivate={activate}
                />
              ))}
            </>
          )}
        </div>

        <div className="flex flex-none items-center gap-2 border-t px-3 py-2">
          <span className="min-w-0 flex-1 text-xs text-muted-foreground">
            Enter types a command at the focused pane&rsquo;s prompt. No Return is sent
            with it; your shell&rsquo;s key bindings apply. A prompt opens its Thread; a line
            of scrollback opens the pane it is in, and a line of a file opens the file there.
          </span>
          {/* Said rather than left to be inferred from a list that has not changed yet:
              between a keystroke and an answer, the rows on screen are the previous
              query's. */}
          {(searching || running) && <span className="text-xs text-muted-foreground">Searching…</span>}
          {running && (
            <Button
              data-testid="universal-search-stop"
              variant="outline"
              size="xs"
              title={t("search.stop.hint")}
              onClick={() => {
                stop.current();
                // The button is about to go, and the keyboard would go with it.
                inputRef.current?.focus();
              }}
            >
              {t("search.stop")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A sentence in the results: the colour, the 12px floor and the 62ch measure. */
const NOTE = "max-w-[62ch] p-4 text-sm text-muted-foreground";

/** A section's sentence, inset to line up with the rows above it rather than owning a panel. */
const SECTION_NOTE = "max-w-[62ch] px-4 pt-2 pb-4 text-sm text-muted-foreground";

/** A native `<select>` drawn at the chips' height; native because the tests drive it with `change`. */
function pickerClass(on: boolean): string {
  return `h-7 rounded-md border bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
    on ? "border-primary text-primary" : "border-border"
  }`;
}

/** The word naming a filter row, at a fixed width so both rows start their chips on one edge. */
const ROW_LABEL = "w-[52px] flex-none text-xs text-muted-foreground";

/**
 * The eight filters, in two rows because they are two different kinds of question.
 *
 * The first asks *which kinds of thing*, and every chip in it is a member of a set —
 * pressing one narrows to it, pressing it again puts it back. The second asks *which of
 * those*, and every control in it is a property of a result. Running them together in one
 * wrapping row would put "Prompts" and "Failed" side by side as though they were the same
 * kind of choice, and they are not: one decides what is searched, the other what counts
 * as a match.
 *
 * A control appears only where its vocabulary can produce a different answer. That is the
 * rule History states for its host control and it applies to all four list controls here,
 * with the thresholds differing for a reason given at each one.
 */
function Filters({
  state,
  onChange,
  vocabulary,
  project,
}: {
  state: FilterState;
  onChange: (next: FilterState) => void;
  vocabulary: Vocabularies;
  /** The open project, or null when the workspace is not pointed at one. */
  project: string | null;
}) {
  const set = (patch: Partial<FilterState>) => onChange({ ...state, ...patch });
  const toggleKind = (kind: ContentKind) =>
    set({
      kinds: state.kinds.includes(kind)
        ? state.kinds.filter((k) => k !== kind)
        : [...state.kinds, kind],
    });

  return (
    <div className="flex min-w-0 flex-none flex-col gap-1.5 border-b px-3 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <span className={ROW_LABEL}>
          {t("search.row.search")}
        </span>
        {CONTENT_KINDS.map((kind) => {
          const [label, hint] = CONTENT_LABELS[kind];
          // Nothing pressed means everything, so no chip is drawn as selected until one
          // is — a row where all five look chosen would say the same thing as a row where
          // none do, in a louder voice.
          const on = state.kinds.includes(kind);
          return (
            <Chip
              key={kind}
              testId={`universal-search-kind-${kind}`}
              on={on}
              onToggle={() => toggleKind(kind)}
              label={label}
              hint={t("search.kind.suffix", { hint })}
            />
          );
        })}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-1">
        <span className={ROW_LABEL}>
          {t("search.row.narrow")}
        </span>
        {/* Absent rather than inert where there is no project: the workspace has no root
            until `environment` lands, and a chip that sends no project when pressed is a
            control that changes nothing. */}
        {project !== null && (
          <Chip
            testId="universal-search-filter-project"
            on={state.thisProject}
            onToggle={() => set({ thisProject: !state.thisProject })}
            label={t("search.filter.thisProject")}
            hint={t("search.filter.thisProject.hint", { project })}
          />
        )}
        <Chip
          testId="universal-search-filter-failed"
          on={state.failed}
          onToggle={() => set({ failed: !state.failed })}
          label={t("search.filter.failed")}
          hint={t("search.filter.failed.hint")}
        />
        <Chip
          testId="universal-search-filter-errors"
          on={state.errors}
          onToggle={() => set({ errors: !state.errors })}
          label={t("search.filter.errors")}
          hint={t("search.filter.errors.hint")}
        />

        {/* One branch is still worth a control, and one machine is not, which is the
            difference between two columns. `host` is NOT NULL, so every Block has one and
            a single-entry vocabulary can only ever select every row. `git_branch` is
            nullable — a Block from a pane outside a repository has none — so choosing
            the one branch there is separates the Blocks that ran on it from the ones
            that ran nowhere in particular. */}
        {vocabulary.branches.length > 0 && (
          <Picker
            testId="universal-search-filter-branch"
            label={t("search.filter.branch")}
            all={t("search.filter.branch.all")}
            value={state.branch}
            options={vocabulary.branches}
            onChange={(branch) => set({ branch })}
            hint={t("search.filter.branch.hint")}
          />
        )}
        {vocabulary.agents.length > 0 && (
          <Picker
            testId="universal-search-filter-agent"
            label={t("search.filter.agent")}
            all={t("search.filter.agent.all")}
            value={state.agent}
            options={vocabulary.agents}
            onChange={(agent) => set({ agent })}
            hint={t("search.filter.agent.hint")}
          />
        )}
        {/* Below two machines there is nothing to choose between, and a control whose
            every setting shows the same rows is a control that does nothing. The same
            threshold History uses, for the same reason. */}
        {vocabulary.hosts.length > 1 && (
          <Picker
            testId="universal-search-filter-host"
            label={t("search.filter.host")}
            all={t("search.filter.host.all")}
            value={state.host}
            options={vocabulary.hosts}
            onChange={(host) => set({ host })}
            hint={t("search.filter.host.hint")}
          />
        )}
        {/* Empty on *every* install today, not just a fresh one, because nothing in the
            interface writes a tag: the column, the `LIKE` clause and `block_set_tags` are
            all real and tested, and no shipping caller invokes the command — which
            `ipc.registered.test.ts` asserts by name. So this control is written and
            unreachable, which the header says out loud rather than leaving it to be
            counted. What it must not do is appear with nothing behind it. */}
        {vocabulary.tags.length > 0 && (
          <Picker
            testId="universal-search-filter-tag"
            label={t("search.filter.tag")}
            all={t("search.filter.tag.all")}
            value={state.tag}
            options={vocabulary.tags}
            onChange={(tag) => set({ tag })}
            hint={t("search.filter.tag.hint")}
          />
        )}

        <select
          data-testid="universal-search-filter-within"
          value={state.within}
          aria-label={t("search.filter.within")}
          title={t("search.filter.within.hint")}
          onChange={(e) => set({ within: e.target.value })}
          className={pickerClass(state.within !== "any")}
        >
          {WITHIN.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </select>
      </div>

      {/* A control that is missing because its vocabulary could not be read, said where
          the control would have been. Every other absence in this row is a decision — one
          machine, no branches recorded — and those are silent on purpose; this one is a
          store that went unread, and drawing it the same way is what would let a locked
          database read as a history with nothing in it. */}
      {vocabulary.unread !== null && (
        <div
          className="text-xs text-muted-foreground"
          data-testid="universal-search-vocabulary-unread"
        >
          {vocabulary.unread}
        </div>
      )}

      {/* The limit of the agent filter, said where it is set rather than left to be
          inferred from a shorter list. A `title` alone would be a hover, which is no
          answer at all for somebody driving this from the keyboard. */}
      {state.agent !== null && (
        <div
          className="text-xs text-muted-foreground"
          data-testid="universal-search-agent-caveat"
        >
          Only what {state.agent}'s Threads ran. A command you typed in a plain pane has no
          Thread, so it is not here even if it matches.
        </div>
      )}
    </div>
  );
}

/** A filter chip: on, off, and saying which it is to a screen reader as well as to an eye. */
function Chip({
  testId,
  on,
  onToggle,
  label,
  hint,
}: {
  testId: string;
  on: boolean;
  onToggle: () => void;
  label: string;
  hint: string;
}) {
  return (
    <Button
      data-testid={testId}
      variant="outline"
      size="xs"
      onClick={onToggle}
      title={hint}
      aria-pressed={on}
      className={cn(on && "border-primary text-primary")}
    >
      {label}
    </Button>
  );
}

/** One value out of a vocabulary, or none of them. */
function Picker({
  testId,
  label,
  all,
  value,
  options,
  onChange,
  hint,
}: {
  testId: string;
  label: string;
  /** What "no choice" reads as, which is a sentence rather than a blank row. */
  all: string;
  value: string | null;
  options: string[];
  onChange: (value: string | null) => void;
  hint: string;
}) {
  return (
    <select
      data-testid={testId}
      value={value ?? ""}
      aria-label={label}
      title={hint}
      onChange={(e) => onChange(e.target.value || null)}
      className={pickerClass(value !== null)}
    >
      <option value="">{all}</option>
      {options.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </select>
  );
}

/** One source's heading, count, rows, and whatever it has to say about being empty. */
function Group({
  section,
  query,
  index,
  selectedRef,
  onHover,
  onActivate,
}: {
  section: DrawnSection;
  query: string;
  index: number;
  /**
   * Attached to the selected row, wherever in the five groups it happens to be.
   *
   * One ref shared across every group rather than one per group, because the selection
   * is one position in the flat list the arrow keys walk — and it is the box, not the
   * group, that has to scroll it into view.
   */
  selectedRef: React.Ref<HTMLButtonElement>;
  onHover: (index: number) => void;
  onActivate: (row: Row) => void;
}) {
  const masked = useMasked();
  return (
    <div data-testid={`universal-search-group-${section.source}`}>
      {/*
        The redesign's group header: the name, a hairline running to the end of the row,
        and the count hard right. The rule moved *into* the row from the top of the group
        for a reason worth keeping — a full-width line above a heading separates the
        heading from its own rows, and this one separates the heading from the space
        beside it. The count then reads as belonging to the group rather than floating.

        The line is a `<span>` with a background and `aria-hidden`, not an `<hr>`: `hr` is
        a thematic break in the accessibility tree, and there is no break here.
      */}
      <div className="flex min-w-0 items-center gap-3 px-4 pt-4 pb-2">
        <span
          data-slot="search-group-heading"
          className="flex-none text-xs font-medium text-muted-foreground"
        >
          {section.heading}
        </span>
        <span aria-hidden="true" className="h-px min-w-0 flex-1 bg-border" />
        <span
          className="flex-none text-xs tabular-nums text-muted-foreground"
          data-testid={`universal-search-count-${section.source}`}
        >
          {countLabel(section)}
        </span>
      </div>

      {section.unavailable !== null ? (
        // The source's own sentence, in place of the rows it has none of. A section
        // drawing "0 matches" here would be reporting an absence in a store nothing read.
        //
        <div
          data-slot="empty"
          className={SECTION_NOTE}
          data-testid={`universal-search-unavailable-${section.source}`}
        >
          {section.unavailable}
          {/* The clause the host does not write, on the one kind of source that needs
              it. See `Section.permanent`. */}
          {section.permanent && (
            <>
              {" "}
              There is no table behind these, so this is not the same answer as “nothing
              matched”.
            </>
          )}
        </div>
      ) : section.rows.length > 0 ? (
        section.rows.map((row) => (
          <CommandItem
            key={row.key}
            data-testid="universal-search-result"
            ref={row.index === index ? selectedRef : undefined}
            selected={row.index === index}
            onMouseEnter={() => onHover(row.index)}
            // The row that was clicked, not the row that was selected. A pointer normally
            // moves over a row before pressing it and the hover above has already made
            // them the same, but the two can be told apart — a click with no pointer
            // motion before it — and a picker that then acted on a different row would be
            // filling a pane with a command nobody pointed at.
            onClick={() => onActivate(row)}
            className="mx-1.5 w-[calc(100%-0.75rem)]"
          >
            <span
              className={cn(
                "min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-sm",
                row.mono && "font-mono",
              )}
              title={masked(row.label)}
            >
              {masked(row.label)}
            </span>
            {row.place && (
              <span className="flex max-w-[45%] flex-none" title={row.place}>
                <PathLabel path={row.place} />
              </span>
            )}
            {row.hint && (
              <span className="max-w-[220px] flex-none overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground">
                {masked(row.hint)}
              </span>
            )}
          </CommandItem>
        ))
      ) : section.matches > 0 ? (
        // Counted by the source and drawn by nothing here, which this build cannot happen
        // to do today: every source it knows maps to a hit variant it knows. Said out
        // loud rather than left as a count with no rows under it.
        <div
          data-slot="empty"
          className={SECTION_NOTE}
          data-testid={`universal-search-undrawn-${section.source}`}
        >
          This source reported {section.matches} match{section.matches === 1 ? "" : "es"}{" "}
          and this build could not draw {section.matches === 1 ? "it" : "them"}.
        </div>
      ) : (
        <div
          data-slot="empty"
          className={SECTION_NOTE}
          data-testid={`universal-search-empty-${section.source}`}
        >
          {section.empty(query)}
        </div>
      )}

      {/* What a count from this source does not rule out, drawn whether or not there
          were matches: a bounded search that found three has the same gap behind it as
          one that found none. */}
      {section.partial !== null && (
        <div
          className="px-4 pb-2 text-xs text-muted-foreground"
          data-testid={`universal-search-partial-${section.source}`}
        >
          {section.partial}
        </div>
      )}
    </div>
  );
}

/**
 * What the heading says beside a source's name.
 *
 * "not searched" rather than a number for a source that could not be asked, because zero
 * is a measurement and there was no measurement. A count that has hit the per-source
 * limit says so: twenty matches out of twenty asked for is not twenty matches in the
 * store, and a bare number there would be the same overstatement `partial` exists to
 * prevent one layer down.
 */
function countLabel(section: DrawnSection): string {
  if (section.unavailable !== null) return "not searched";
  const counted = `${section.matches} match${section.matches === 1 ? "" : "es"}`;
  if (section.running) return `${counted} so far`;
  return section.atLimit ? `${counted} · the most asked for` : counted;
}

/**
 * Where a line was found, in the two names the workspace already gives that pane.
 *
 * The tab first, because that is what the strip says and what activating the row will
 * switch to; the pane's own title second, which is the only thing telling two halves of a
 * split apart. Both are read the way the rest of the interface reads them — `oscTitle`
 * before the name Tervin gave it — so a row here and the tab strip cannot disagree about
 * what a pane is called.
 */
function whereIs(paneId: string, s: ReturnType<typeof useWorkspace.getState>): string {
  const tab = s.tabs.find((each) => each.root && listPanes(each.root).includes(paneId));
  const pane = s.panes[paneId];
  // A pane with a terminal but no record is a pane closing while the box is open. Named
  // as gone rather than left blank, which would read as a row belonging nowhere.
  if (!tab || !pane) return "a pane that has closed";
  return `${tabDisplayTitle(tab, s.panes)} · ${pane.oscTitle ?? pane.title}`;
}

/**
 * Which filter stood a source down, in the host's own register.
 *
 * The same sentence shape `search_everything` writes for its four sources, and written
 * here for the two it does not know of. Every filter is named because a line of text
 * answers none of them: it has no branch, no exit status, no tag and no agent.
 */
function cannotAnswer(sentence: "search.scrollback.filtered" | "search.text.filtered", f: FilterState): string {
  const set: string[] = [];
  if (f.thisProject) set.push("project");
  if (f.branch !== null) set.push("branch");
  if (f.host !== null) set.push("host");
  if (f.agent !== null) set.push("agent");
  if (f.within !== "any") set.push("date");
  if (f.failed) set.push("status");
  if (f.tag !== null) set.push("tag");
  if (f.errors) set.push("errors");
  const last = set.pop();
  const named = set.length > 0 ? `${set.join(", ")} and ${last}` : last;
  // The plural counts the filters actually named: `set` has had the last one popped
  // off for the "a, b and c" join, so one filter is an empty `set` and `n` of 1.
  return t(sentence, { named: named ?? "", n: set.length + 1 });
}

const findSentence = (findChord: string | null): string =>
  findChord !== null ? t("search.scrollback.find", { chord: findChord }) : t("search.scrollback.findUnbound");

/**
 * What a count from the panes does not rule out. Drawn whether or not anything matched,
 * which is what `partial` is for one layer down: a capped scan that found two has the same
 * gap behind it as one that found none.
 */
function scrollbackBound(answer: ScrollbackAnswer, findChord: string | null): string {
  return [
    answer.stopped && t("search.stopped"),
    t("search.scrollback.bound", { panes: answer.panes, rows: answer.perPane, find: findSentence(findChord) }),
    answer.secret > 0 && t("search.scrollback.secret", { n: answer.secret }),
    answer.inPart > 0 && t("search.scrollback.inPart", { n: answer.inPart }),
  ]
    .filter(Boolean)
    .join(" ");
}

/** What the search of the files read, why it ended if it ended early, and what it left out. */
function textBound({ files, report }: TextAnswer): string {
  if (report === null) return t("search.text.reading", { n: files });
  const left = [
    report.too_large > 0 && t("search.text.left.large", { n: report.too_large }),
    report.not_text > 0 && t("search.text.left.binary", { n: report.not_text }),
    report.unreadable > 0 && t("search.text.left.unreadable", { n: report.unreadable }),
    report.too_deep > 0 && t("search.text.left.deep", { n: report.too_deep }),
    report.long_lines > 0 && t("search.text.left.lines", { n: report.long_lines }),
  ].filter(Boolean);
  return [
    report.stopped === "asked" && t("search.stopped"),
    report.stopped === "time" && t("search.text.time"),
    report.stopped === "matches" &&
      t(report.matches < TEXT_ROWS_ALONE ? "search.text.matches" : "search.text.matches.all", {
        n: report.matches,
        most: TEXT_ROWS_ALONE,
      }),
    t("search.text.read", { n: report.files }),
    left.length > 0 && t("search.text.left", { left: left.join(", ") }),
    report.cut_files > 0 && t("search.text.cut", { n: report.cut_files }),
    t("search.text.scope"),
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * One hit as a row: what it says, and what activating it does.
 *
 * Every branch either fills the focused pane or opens the surface the thing lives on.
 * Nothing here submits anything — see the header.
 */
function rowFor(
  hit: api.SearchHit,
  fill: (command: string) => boolean,
  s: ReturnType<typeof useWorkspace.getState>,
): Omit<Row, "index"> {
  switch (hit.kind) {
    case "block": {
      const block = hit.block;
      return {
        key: `block.${block.id}`,
        label: block.command,
        mono: true,
        // The project it ran in, falling back to the machine: a Block found by searching
        // everything is very often from somewhere other than where you are standing.
        hint: [block.status, block.project ?? block.host].filter(Boolean).join(" · "),
        activate: () => fill(block.command),
      };
    }
    case "prompt": {
      const prompt = hit.prompt;
      return {
        key: `prompt.${prompt.event_id}`,
        label: prompt.text,
        mono: false,
        // Who said it first, because that is what tells a question from an answer at a
        // glance, then the runtime it was said to.
        hint: [
          prompt.kind === "user.prompted" ? "you" : "agent",
          prompt.runtime_id,
        ].join(" · "),
        activate: () => {
          if (!prompt.thread_id) {
            // Recorded outside a Thread, which the schema allows. There is nothing to
            // open, and saying so beats a row that did nothing when it was pressed.
            s.pushNotice(t("search.prompt.noThread"));
            return;
          }
          // Loaded from the event store: the Thread may have ended long ago and only
          // exist on disk. The same route the prompt history's own Open Thread takes.
          void s
            .openStoredThread(prompt.thread_id)
            .then(() => s.setSurface("agents"))
            .catch((error) => s.pushNotice(describeError(error)));
        },
      };
    }
    case "file": {
      const file = hit.file;
      return {
        key: `file.${file.path}`,
        label: file.path,
        mono: true,
        // The palette's own wording for the same two acts, so a path found in either
        // list promises the same thing.
        hint: file.is_dir ? "cd" : "open",
        activate: () =>
          fill(file.is_dir ? `cd ${quoteForShell(file.path)}` : quoteForShell(file.path)),
      };
    }
    case "commit": {
      const commit = hit.commit;
      return {
        key: `commit.${commit.sha}`,
        label: commit.subject,
        mono: false,
        hint: commitHint(commit),
        // The short sha is hex, so there is nothing here to quote.
        activate: () => fill(`git show ${commit.short_sha}`),
      };
    }
  }
}
