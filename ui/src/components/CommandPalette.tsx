/**
 * The command palette.
 *
 * One fuzzy-searchable surface over actions, panes, tabs, surfaces, saved arrangements,
 * background tasks, Blocks, aliases, every bound key, this repository's branches and
 * recent commits, the hosts in the user's SSH config, the connections they saved, and
 * the workflows and notebooks this project committed.
 *
 * ## Ranking, and how far context reaches
 *
 * Tiers, not learning. A prefix match on the label beats a substring, which beats a hit
 * anywhere in the row, which beats a subsequence — five fixed steps a hundred points
 * apart, with nothing remembered between sessions and nothing counted. A palette that
 * reorders unpredictably is worse than one that is boring and learnable.
 *
 * This paragraph used to say that ranking was context-aware "only in the sense that
 * exact prefix matches win". It is more than that now, and the reason it is still one
 * short paragraph is the bound: context adds a fixed {@link CONTEXT_BOOST} to one named
 * category under one named condition, and the boost is half the distance between two
 * tiers. So it reorders rows that already matched equally well and can never lift a
 * subsequence match above a prefix match, whatever the workspace is doing. Two
 * conditions exist, both read from state already in the store — branches while the
 * repository has tracked changes, agent rows while a Thread is waiting on the user —
 * and {@link contextBoost} is the whole list. Spec 17.4 asks for context-aware ranking;
 * this is the version of it a user can predict without being told about it.
 *
 * ## What is read, and when
 *
 * Most rows are state the workspace already holds: the tabs, the tasks mirrored from
 * the host's registry, the SSH aliases the Connections panel parsed. Four sources are
 * not, and each is fetched on the schedule its cost deserves.
 *
 * The file rows are fetched per keystroke, because 200,000 paths is not a list to ship
 * across IPC and rank in the frontend. Everything else — the saved arrangements, the
 * branches, the commits, the saved connections — is fetched **once, when the palette
 * opens**, and ranked locally by `rank` below. `git_branches` and `git_log` each fork a
 * `git` subprocess and `connection_profiles` reads a file and resolves a launch command
 * per row, so a fetch on `[query]` would be a process per character for lists that
 * change when somebody commits or saves something.
 *
 * A read that fails leaves no rows, and the palette does not say why: it has one line
 * per row and no room for a reason. The surfaces that own these lists do say — the
 * Connections panel names a saved-connection file it could not read, Review says what
 * git said — which is where a reader is sent by the empty state below.
 *
 * ## No row here submits a command
 *
 * A row fills the focused pane, opens a surface, or opens a pane of its own; pressing
 * Return on a prompt is a separate act by a person. `CLAUDE.md`'s invariants hold that
 * for every picker and this file follows it too — which is why a workflow row opens the
 * workflow panel with its rendered lines on screen rather than starting the sequence,
 * and why a branch row writes `git switch` and checks nothing out. The palette offers;
 * the surface that shows the commands is where they are agreed to.
 *
 * The third of those is not an exception to the second. "New pane", a terminal profile,
 * a saved arrangement and a connection all open a pane, and what a pane does when it
 * opens is start a shell — asking for one is the request, not a command smuggled into a
 * prompt somebody was already using.
 *
 * The empty state is the same rule with no row behind it. When nothing matches, Return
 * puts what was typed on the focused pane's prompt, verbatim and with no Return. That is
 * the mockup's shape — an empty state that offers the next action rather than reporting a
 * dead end — reached with the mechanism every other row here uses. The mockup's own
 * words were *"No matches. ⌘⏎ runs it in the focused pane"*, and neither half of that
 * survived: sending the Return is the one thing a picker may not do, and ⌘⏎ already
 * sends a prompt to an agent.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, Check, Columns2, CornerDownLeft, Ellipsis, Eye, Plus, SquareTerminal, type LucideIcon } from "lucide-react";
import { WaitingGlyph } from "../design/tervin/StateGlyph";
import { NAV_ICONS } from "../shell/nav-icons";
import * as api from "../lib/api";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command";
import { Toggle } from "./ui/toggle";
import { makeTaskFromPane } from "../lib/blocktask";
import { keymapInForce } from "../lib/ghostty";
import { ACTION_STATUS, DEFAULT_BINDINGS } from "../lib/keymap";
import { currentProjectFirst, projectName } from "../lib/layouts";
import { goToSpace, moveTabsToSpace, renameSpace } from "../lib/asides";
import { frontTab, spaceHere, spacesInUse, stripTabs } from "../lib/spaces";
import { asksFirst } from "../lib/templates";
import { openFileInSplit, openPageInSplit, openThreadInSplit } from "../lib/filepane";
import { ARRANGE_PRESETS, listPanes } from "../lib/panes";
import { EXTENSION_HANDLE } from "../design/themes";
import { useMasked } from "../lib/cover";
import { t } from "../lib/strings";
import { openWithVariables } from "../lib/variablesets";
import { isInForce, loadSettingsSets, switchToSet, useSettingsSets } from "../lib/settingssets";
import { isFarBlock } from "../terminal/farshell";
import { runsInNotice } from "../terminal/runsin";
import {
  defaultPaneFields,
  describeError,
  LAYOUT_MODES,
  newPaneCwd,
  tabDisplayTitle,
  threadsNeedingUser,
  useWorkspace,
  waitingItems,
} from "../lib/store";
import {
  chooseProject,
  closeOtherTabs,
  colourFolder,
  folderOf,
  formatTokens,
  formatUsd,
  railCost,
  requestCloseTabs,
  stepPaneLayout,
  requestReplaceTab,
  runAction,
  SURFACES,
} from "../App";
import { actingOn } from "../surfaces/terminal/pickedtabs";
import { broadcastChoices, takeBroadcastChoice } from "../lib/broadcasttabs";
import { FOLDER_COLOURS, folderName } from "../lib/foldercolours";
import { muteProject, showPastNotices, useNoticeMutes } from "../lib/noticemutes";
import { toggleTerminalColumn } from "../surfaces/terminal/useTerminalSurface";
import { sshDetail } from "./ConnectionsPanel";
import { openSignedIn } from "./KeptSignIns";
import { askForAgentsMd } from "./ProjectInstructions";
import { paneWriteRefusal, sendToWindow, writeToPane } from "./TerminalPane";
import { useOtherWindows, windowName } from "./otherwindows";

/**
 * The four groups the design draws, in the order it draws them.
 *
 * With nothing typed the list is in this order. With a query the groups are ordered by
 * their best match, so the first row, the one Return takes, is always the best match in
 * the palette and never merely the first row of the first group.
 */
export const PALETTE_GROUPS = () => [
  ["waiting", t("commandPalette.waitingOnYou")],
  ["goto", t("commandPalette.goTo")],
  ["terminal", t("commandPalette.terminal")],
  ["show", t("commandPalette.show")],
] as const;

export type PaletteGroup = ReturnType<typeof PALETTE_GROUPS>[number][0];

/**
 * Every kind of row there is, and which group each is drawn in where the row does not say.
 *
 * The one list of kinds: `Entry.category` is a key of it, so a kind that is not here does not
 * compile, and the limit to one kind (#985) is offered from these keys.
 *
 * A place or an arrangement of the window is Go to; a panel, a document or a readout is
 * Show; everything that acts on a pane, opens one or fills one is Terminal.
 */
const GROUP_BY_CATEGORY = {
  Waiting: "waiting",
  Surface: "goto",
  Tab: "goto",
  Layout: "goto",
  Arrangement: "goto",
  Show: "show",
  Help: "show",
  Task: "show",
  Workflow: "show",
  Notebook: "show",
  Text: "show",
  Workspace: "terminal",
  Agents: "terminal",
  "Terminal profiles": "terminal",
  Panes: "terminal",
  History: "terminal",
  Alias: "terminal",
  Branch: "terminal",
  Commit: "terminal",
  Connection: "terminal",
  "SSH host": "terminal",
  Keyboard: "terminal",
  Folder: "terminal",
  File: "terminal",
} as const satisfies Record<string, PaletteGroup>;

export type PaletteKind = keyof typeof GROUP_BY_CATEGORY;
const KINDS = Object.keys(GROUP_BY_CATEGORY) as PaletteKind[];

const isKind = (kind: string): kind is PaletteKind => Object.hasOwn(GROUP_BY_CATEGORY, kind);

/** A kind as it is drawn. The kind is an id, and stays what the code compares. The completion menu ranks kinds of its own. */
const kindWord = (kind: string): string => (isKind(kind) ? t(`palette.kind.${kind}`) : kind);

function groupOf(entry: Entry): PaletteGroup {
  return entry.group ?? GROUP_BY_CATEGORY[entry.category];
}

/**
 * The kind a query is limited to, and the words left to look for: `branch: retry` is the
 * branches that match "retry". The prefix in the field is the whole of the state. A press on a
 * kind writes it, so what is on is read in the field and taken off with Backspace.
 */
export function limitOf(query: string): { kind: PaletteKind | null; words: string } {
  const colon = query.indexOf(":");
  const name = query.slice(0, Math.max(colon, 0)).trim().toLowerCase();
  const kind = KINDS.find((each) => each.toLowerCase() === name || kindWord(each).toLowerCase() === name) ?? null;
  // `file://` begins an address, not a search for a file.
  return kind && !query.startsWith("//", colon + 1) ? { kind, words: query.slice(colon + 1).trimStart() } : { kind: null, words: query };
}

/**
 * How many rows of a group are drawn while nothing is typed.
 *
 * The untyped palette is a menu of what there is, four short groups a person can read,
 * and the full list is one character away. Ten holds the nine places and a few tabs.
 */
const UNTYPED_ROWS_PER_GROUP = 10;

/** How many of the best file matches can be opened in a split: past these, a longer word is quicker. */
const SPLIT_ROWS = 3;

/**
 * The Terminal and Show groups are three rows each while nothing is typed, as the design
 * draws them, so all four groups are on screen on first open. The rest is one character
 * away. The Terminal group leads with these three, in this order.
 */
const UNTYPED_SHORT_GROUP = 3;
const UNTYPED_TERMINAL_FIRST = ["tab.new", "split.h", "thread.new"];

/** The kinds the host answers for, which have no row until something is asked. */
const HOST_KINDS: ReadonlySet<PaletteKind> = new Set(["File", "Folder", "Text"]);

/** The four places the sidebar names; the rest live under More and wear its glyph. */
const SIDEBAR_PLACES = new Set(["terminal", "board", "agents", "review"]);

/** The glyph an untyped row is drawn with, where its own entry does not name one. */
const CATEGORY_ICON: Record<string, LucideIcon> = {
  Show: Eye,
  Workspace: SquareTerminal,
  Agents: Bot,
};

/** A row. Exported with {@link rank}, which cannot be tested without one. */
export interface Entry {
  id: string;
  label: string;
  category: PaletteKind;
  /** The glyph drawn in place of the category while nothing is typed. */
  icon?: LucideIcon;
  /** A waiting row's state, drawn as its glyph in the attention colour. */
  waiting?: "waitingApproval" | "waitingAnswer";
  /** The design's shorter label, drawn in the untyped menu; `label` is what typing finds. */
  menuLabel?: string;
  /**
   * Found by typing and not listed in the untyped menu: the views spec 048 folded into
   * Board and History, which the History row's own label names.
   */
  typedOnly?: boolean;
  /** Drawn over as many lines as it takes: a label that names what the press acts on. */
  wraps?: boolean;
  /** The group this row is drawn in, where its category does not decide it. */
  group?: PaletteGroup;
  /**
   * Whether the label is machine text.
   *
   * The redesign draws a palette row's label in the interface face: what most rows carry
   * is the *name of an action* — "Detach this pane to its own window", "Switch to the
   * light theme" — and a sentence set in monospace reads as something that could be typed
   * at a prompt, which is exactly the wrong promise for a row that changes a setting.
   * This file drew all of them in mono, which is why the palette looked like a log where
   * the reference looks like a menu.
   *
   * The exceptions are the rows whose label really is a string a shell would take: a
   * command out of history, an alias, a branch, a path. `UniversalSearch` already draws
   * the same distinction on `Row.mono` and in the same words — a command, a path or a sha
   * is mono; a prompt and a commit subject are prose — so a commit found in either box is
   * set in the same face by the same rule rather than by two.
   */
  mono?: boolean;
  hint?: string;
  /**
   * The row's chord as a binding is written — `mod+shift+p` — matched by `rank` and
   * never drawn.
   *
   * Both spellings have to be searchable and only one of them can be on screen. The
   * hint carries `⇧⌘P`, which is what a user reads off a row and cannot type back into
   * the box; this is the form Settings → Keyboard writes and the one they can.
   */
  keys?: string;
  /**
   * Why this row cannot do the thing its label names, when it cannot.
   *
   * The redesign's palette keeps rows that answer nothing and prints the reason beside
   * them in the accent, rather than dropping them — an action missing from a list that
   * claims to cover the product is a worse answer than one that says what pressing it
   * gets you. A bound action `ACTION_STATUS` records as dispatched by nothing uses it.
   *
   * It occupies the row's right-hand column *instead of* {@link hint}, never beside it,
   * and that is a decision rather than a layout constraint. The column is one thing per
   * row, and for a refused row the honest thing to put in it is the reason: `search.next`
   * carries ⌘G, and printing that chord would be an instruction to press a key that
   * finds nothing.
   *
   * Shortened to what the column can hold — {@link openingSentence} — because pressing
   * the row is what puts the whole reason on screen, as a notice. Matched by {@link rank}
   * for the same reason `hint` is: somebody who read a reason off a row and came back
   * looking for it has only those words to search with.
   */
  reason?: string;
  /**
   * Do what the row offers. `false` is a refusal the row has already said, and keeps the
   * palette open on the row that was pressed; closing over it would look exactly like
   * the fill that did not happen.
   */
  run: () => boolean | void;
  /**
   * A word this row cannot be run without, asked for in the palette's own box.
   *
   * Activating such a row does not close the palette: the query box becomes the answer
   * box, {@link Ask.prompt} says what is being asked for, and Return hands the text to
   * {@link Ask.answered}. Escape closes the palette outright — `overlay.close` answers
   * it on `window` in capture, so there is no smaller step for it to take.
   *
   * Four rows use it, naming the active tab or its group and opening a preview or an internet
   * page, which have nowhere else to take a name or an address from, and it is deliberately a field on the row rather
   * than a surface of its own: a second overlay over an overlay would take the keyboard from
   * the one that already has it.
   */
  ask?: Ask;
}

/** What a row that needs a word asks for, and what it does with the answer. */
export interface Ask {
  /** The sentence shown where the results were, in the palette's own voice. */
  prompt: string;
  /** The box's placeholder while the answer is being typed. */
  placeholder: string;
  /** Called with the trimmed answer. Never called with an empty one. */
  answered: (answer: string) => void;
}

/**
 * The rows whose id is not the id of the binding they carry.
 *
 * The palette named these before the keymap did, and an entry id is the key React lists
 * a row under and the handle the selection is read through — so the map moves rather
 * than the row. It answers two questions: which chord a row is searchable by, and which
 * bindings the keyboard rows still have to offer, so that Split right is not offered
 * twice under two names.
 */
const BINDING_BY_ENTRY: Record<string, string> = {
  "split.h": "pane.split.right",
  "split.v": "pane.split.down",
  "search.terminal": "search.open",
  settings: "settings.open",
};

/**
 * Bound actions that deliberately get no keyboard row, and why.
 *
 * Each of them would be a row that changes nothing or says something untrue once it is
 * pressed, which is worse than an action reachable only by its chord.
 */
const NOT_A_PALETTE_ROW = new Set([
  // This palette, from inside itself. Activating any row closes it, so the row would
  // open what is already open and then shut it.
  "palette.open",
  // Closing an overlay is what activating a row already does.
  "overlay.close",
  // It denies the request drawn where the keyboard is, and with the palette open the
  // keyboard is in the palette.
  "approval.deny",
]);

/**
 * How many commits the palette holds.
 *
 * Enough that a commit from last week is still findable by its subject in a repository
 * seeing thirty a day, and small enough that reading them stays the one `git log` the
 * host already clamps at 500. Ranking happens locally, so the number is a bound on what
 * is held in the frontend rather than on what a query costs.
 */
const RECENT_COMMITS = 200;

/**
 * How wide the category column is drawn, in pixels.
 *
 * Nothing clips this column — the span has no `overflow`, so a name too long for it
 * paints across the label beside it rather than ending in an ellipsis — which is why
 * the number is chosen from the widest name the palette can emit rather than left to
 * the browser. It was 74, which fitted the categories in front of whoever chose it and
 * was 13px short of "Terminal profiles" by the time that one arrived.
 *
 * The widest is "Terminal profiles" at 95.43px: the sum of the `hmtx` advances of its
 * characters in Inter 400, the face the palette is drawn in since spec 048, at 12px and
 * ignoring kerning, which makes it an upper bound. 96 is the next 4px step that clears
 * it. `palette.ranking.dom.test.tsx` holds the measurement for every category and fails
 * when one is added without being measured.
 */
export const CATEGORY_COLUMN = 96;

/**
 * What being in context is worth to a row's score.
 *
 * Fixed, and deliberately smaller than the 100 points between two tiers in {@link rank}
 * — so a boost reorders rows that matched equally well and can never move a subsequence
 * match above a prefix match. Half a tier is far more than the sub-point tiebreak on
 * label length, so within a tier the boost decides; it is not so large that a reader
 * has to know the workspace's state to predict the order across tiers.
 *
 * The alternative was frecency, and it is the wrong instrument here. A palette that has
 * learned something cannot be predicted by the person using it, and this one is
 * navigated by muscle memory — two characters and Return — where an order that changed
 * because of what happened yesterday is how the wrong row gets taken.
 */
export const CONTEXT_BOOST = 50;

export function CommandPalette({ onNewPane }: { onNewPane: () => void }) {
  const masked = useMasked();
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<api.Completion[]>([]);
  const [passages, setPassages] = useState<api.KnowledgePassage[]>([]);
  const [branches, setBranches] = useState<api.Branch[]>([]);
  const [commits, setCommits] = useState<api.Commit[]>([]);
  const [saved, setSaved] = useState<api.SavedConnection[]>([]);
  const [variableSets, setVariableSets] = useState<api.VariableSet[]>([]);
  const settingsSets = useSettingsSets();
  useEffect(loadSettingsSets, []);
  /** The row that is waiting for a word, or null while the rows are on screen. */
  const [ask, setAsk] = useState<Ask | null>(null);
  // While a row asks for a word, what is typed is that word and never a limit.
  const { kind, words } = useMemo(
    () => (ask === null ? limitOf(query) : { kind: null, words: query }),
    [query, ask],
  );

  // Project files, ranked by the same matcher the composer uses.
  //
  // Fetched rather than filtered locally: the index can hold 200k paths, and
  // shipping that to the frontend to filter would cost far more than a query.
  useEffect(() => {
    let cancelled = false;
    if (kind !== null && kind !== "File" && kind !== "Folder") {
      setFiles([]);
      return;
    }
    const want = kind === "File" ? "files" : kind === "Folder" ? "dirs" : "any";
    const handle = setTimeout(() => {
      void api
        .pathComplete(words, want, null, 30)
        .then((next) => {
          if (!cancelled) setFiles(next);
        })
        .catch(() => {
          if (!cancelled) setFiles([]);
        });
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [words, kind]);

  // Passages of the project's text (spec 014). A project not switched on is refused by
  // the host before anything is read, and that refusal is an empty list here: the
  // Diagnostics section is where the switch is named.
  //
  // Not while a command asks for its answer: what is typed then is that answer, an address or
  // a name, and a search may send its words to the project's embedder.
  useEffect(() => {
    let cancelled = false;
    if (ask !== null || words.trim().length < 3 || (kind !== null && kind !== "Text")) {
      setPassages([]);
      return;
    }
    const handle = setTimeout(() => {
      void api
        .knowledgeSearch(words)
        .then((next) => {
          // A Thread's transcript is no file to open.
          if (!cancelled) setPassages(next.passages.filter((each) => !each.thread_id).slice(0, 8));
        })
        .catch(() => {
          if (!cancelled) setPassages([]);
        });
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [words, kind, ask]);

  // The saved arrangements, read once when the palette opens and not again.
  //
  // Deliberately not on `[query]` like the file rows above. `workspace_list` is a SQLite
  // read followed by one `workspace_load` per row, so a query per keystroke would be
  // that whole walk repeated per character for a list that changes only when somebody
  // saves an arrangement or forgets one. The store keeps it and the Connections panel
  // fills the same field on the same condition, so whichever of the two is opened first
  // pays for it and the second reads nothing at all.
  useEffect(() => {
    if (!s.layouts) void s.refreshLayouts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Read at every opening: an extension's copy can change at any time, and one that did is not
  // in use, so its workflows get no row.
  useEffect(() => {
    void s.refreshExtensions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The repository and the connections that were saved: three reads that answer the
  // same way for a whole visit to the palette, for the reason the header gives.
  //
  // Once per *opening* rather than once per session, which is where these differ from
  // the arrangements above. An arrangement changes only when somebody saves one from
  // inside Tervin, so the store can hold it; a branch and a commit change when a
  // command in a pane makes them, and a commit made a minute ago that the palette
  // cannot find is worse than the subprocess it costs to look.
  //
  // Each failure is swallowed rather than announced. Outside a repository both git
  // reads answer with an empty list — that is the ordinary case and it is not an error
  // — and the surface that owns each list is where a read that genuinely failed is
  // named. A notice per palette opening would be the same sentence again on a keystroke.
  useEffect(() => {
    let cancelled = false;
    void api
      .gitBranches()
      .then((next) => {
        if (!cancelled) setBranches(next);
      })
      .catch(() => {});
    void api
      .gitLog(RECENT_COMMITS)
      .then((next) => {
        if (!cancelled) setCommits(next);
      })
      .catch(() => {});
    void api
      .variableSets()
      .then((next) => {
        if (!cancelled) setVariableSets(next);
      })
      .catch(() => {});
    void api
      .connectionProfiles()
      .then((next) => {
        if (!cancelled) setSaved(next.profiles);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // The machine's own connections — the aliases in `~/.ssh/config`, among the rest — on
  // the condition the Connections panel uses, so whichever of the two is opened first
  // pays for the scan and the second reads what the store already holds.
  useEffect(() => {
    if (!s.connections) void s.refreshConnections();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // The same keymap the window handler resolves against — `keymapFor` caches on the
  // overrides, so this is the object, not a copy of it. Every chord below is read out
  // of it rather than written beside the entry: a hint is a promise about a key, and
  // one written as a literal keeps making that promise after the binding has moved.
  // Ten of them were literals, and two disagreed with the keymap the day this was
  // written — "⌘⇧I" in an order `formatChord` never emits, and a Zoom hint naming a
  // chord that does not zoom.
  const keymap = keymapInForce(s);
  const windows = useOtherWindows(true);

  const mutes = useNoticeMutes((m) => m.projects);
  const [keepsSignIns, setKeepsSignIns] = useState(false);
  useEffect(() => {
    api.browserProfileStatus().then((status) => setKeepsSignIns(status.unavailable === null)).catch(() => {});
  }, []);
  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    /**
     * The chord for an action, or nothing at all.
     *
     * `keysFor` answers null for an action left unbound in settings and for one that
     * has left `DEFAULT_BINDINGS` since. A row then shows no hint, which is the honest
     * shape: the entry still runs, and there is no key to name.
     */
    const chord = (action: string): string | undefined => keymap.keysFor(action) ?? undefined;
    /**
     * The chords in force, in the spelling a binding is written in.
     *
     * `keysFor` answers the drawn form, which is the only one a hint can be and the one
     * nobody can type. Both end up on the entry — see {@link Entry.keys} — and a
     * rebound action is in here under the chord it has now rather than its default.
     */
    const inForce = new Map(keymap.all().map((binding) => [binding.id, binding.keys]));
    /** The pane every row that acts on one acts on: the focused pane of the active tab. */
    const focusedPane = (): string | null => focusedPaneOf(s);
    /**
     * Put a command line on the focused pane's prompt, with no Return.
     *
     * `CLAUDE.md` for the text — no newline is written here, ever — and the tab
     * rows' surface switch for where it lands: a line typed into a pane on a surface
     * nobody is looking at cannot be read before Return is pressed, and reading it
     * first is the whole of what "fills and does not run" is worth.
     *
     * With no pane there is nothing to fill, and that is said rather than left as a row
     * that did nothing when it was pressed — the same answer the keyboard rows below
     * give for the same absence. A pane whose supervisor this window has lost is the
     * same failure one case further on and is said the same way.
     */
    const fill = (command: string): boolean => {
      const pane = focusedPane();
      // Both refusals, not only the first. A pane whose supervisor this window has lost
      // takes no bytes and says so by returning false, and a fill that reported nothing
      // there is the row that did nothing when it was pressed, one case further on.
      const wrote = pane === null ? null : writeToPane(pane, command);
      if (wrote !== "written") {
        s.pushNotice(
          wrote === null
            ? t("palette.fill.noPane", { text: command })
            : paneWriteRefusal(wrote, t("palette.fill.noShell", { text: command })),
        );
        return false;
      }
      // After the write, so the surface only changes on a write that landed.
      s.setSurface("terminal");
      return true;
    };

    // What is waiting on you, first, from the derivation the sidebar's slot draws.
    //
    // **A row goes to the request and does not answer it.** Return on one shows the pane
    // the agent sits in, or the place the answer is given; the answer is a decision made
    // there, with the whole request on screen. A palette row two characters of fuzzy
    // match from Return may never be an Allow.
    for (const item of waitingItems(s)) {
      const needs = item.kind === "approval" ? t("commandPalette.approve", { needs: item.needs }) : item.needs;
      out.push({
        id: `waiting.${item.id}`,
        label: item.agent === null ? t("commandPalette.answer", { needs }) : t("commandPalette.answer2", { agent: item.agent, needs }),
        category: "Waiting",
        waiting: item.kind === "approval" ? "waitingApproval" : "waitingAnswer",
        run: () => s.showWaiting(item),
      });
    }

    out.push({
      id: "show.sleepy-mode",
      label: t("commandPalette.sleepyMode"),
      category: "Show",
      typedOnly: true,
      run: () => {
        void api.startSleepyMode().catch(() => s.pushNotice(t("commandPalette.couldNotStartSleepyMode")));
      },
    });

    out.push({
      id: "preview.open",
      label: t("commandPalette.openPreview"),
      category: "Show",
      typedOnly: true,
      run: () => {},
      ask: {
        prompt:
          t("commandPalette.enterAPortAHost"),
        placeholder: "3000",
        answered: (address) => {
          // The palette is the one opener; no agent path reaches `preview_open` (034 FR-006).
          void api.previewOpen(address).catch((error: unknown) => {
            s.pushToast({ tone: "bad", text: describeError(error) });
          });
        },
      },
    });

    out.push({
      id: "internet.open",
      label: t("commandPalette.openInternetPage"),
      category: "Show",
      typedOnly: true,
      run: () => {},
      ask: {
        prompt:
          t("commandPalette.enterASitesHttpsAddress"),
        placeholder: "example.com",
        answered: (address) => {
          void api.internetOpen(address).catch((error: unknown) => {
            s.pushToast({ tone: "bad", text: describeError(error) });
          });
        },
      },
    });

    // Offered once the host has said that this Mac can (#1038). Settings, Browser says why not.
    if (keepsSignIns) {
      out.push({
        id: "internet.signedIn",
        label: t("keptSignIns.palette"),
        category: "Show",
        typedOnly: true,
        run: () => {},
        ask: {
          prompt: t("keptSignIns.palette.ask"),
          placeholder: "example.com",
          answered: (address) => void openSignedIn(address),
        },
      });
    }

    // The same two, in a pane of this window (#1029).
    out.push({
      id: "preview.split",
      label: t("commandPalette.openPreviewInASplit"),
      category: "Show",
      typedOnly: true,
      run: () => {},
      ask: {
        prompt:
          t("commandPalette.enterAPortAHost2"),
        placeholder: "3000",
        answered: (address) => openPageInSplit(address, false),
      },
    });
    out.push({
      id: "internet.split",
      label: t("commandPalette.openInternetPageInA"),
      category: "Show",
      typedOnly: true,
      run: () => {},
      ask: {
        prompt:
          t("commandPalette.enterASitesHttpsAddress2"),
        placeholder: "example.com",
        answered: (address) => openPageInSplit(address, true),
      },
    });

    // The readouts the design hides by default, each said once as a notice. Each has its
    // own switch in Settings, Readouts; these rows answer once and leave the switch alone.
    out.push({
      id: "show.tokens",
      label: t("commandPalette.tokenUseForThisPane"),
      category: "Show",
      run: () => {
        const paneId = focusedPane();
        const thread = Object.values(s.threads).find((t) => paneId !== null && t.windowPaneId === paneId);
        const tokens = railCost(thread ?? null)?.tokens ?? null;
        s.pushNotice(
          thread && tokens !== null
            ? t("commandPalette.hasReportedTokens", { title: thread.title, tokens: formatTokens(tokens) })
            : t("commandPalette.noAgentInTheFocused"),
        );
      },
    });
    out.push({
      id: "show.cost",
      // Not "Cost today", which the design draws: no runtime dates what it reports, so
      // the sum is of this window's Threads and the label says that.
      label: t("commandPalette.costReportedInThisWindow"),
      category: "Show",
      run: () => {
        const priced = Object.values(s.threads)
          .map((t) => railCost(t)?.usd ?? null)
          .filter((usd): usd is number => usd !== null);
        s.pushNotice(
          priced.length === 0
            ? t("commandPalette.noAgentInThisWindow")
            : t("commandPalette.reportedByAgentsInThis", { cost: formatUsd(priced.reduce((a, b) => a + b, 0)), n: priced.length }),
        );
      },
    });
    out.push({
      id: "show.load",
      label: t("commandPalette.machineLoad"),
      category: "Show",
      run: () => {
        const says = (name: string, reading: api.LoadReading) =>
          reading.state === "observed" ? `${name} ${Math.round(reading.percent)}%` : `${name}: ${reading.reason}`;
        void api.systemLoad().then(
          (load) => s.pushNotice(`${says("CPU", load.cpu)}. ${says(t("commandPalette.memory"), load.memory)}.`),
          (error: unknown) => s.pushNotice(t("commandPalette.tervinCouldNotAskThis", { reason: describeError(error) })),
        );
      },
    });
    out.push({
      id: "show.versions",
      label: t("commandPalette.toolVersions"),
      category: "Show",
      run: () => {
        const says = (name: string, v: api.ToolVersion) =>
          v.state === "version" ? `${name} ${v.text}` : `${name}: ${v.reason}`;
        void api.toolchain().then(
          (tools) => s.pushNotice(`${says("Node", tools.node)}. ${says("pnpm", tools.pnpm)}.`),
          (error: unknown) => s.pushNotice(t("commandPalette.tervinCouldNotAskThis2", { reason: describeError(error) })),
        );
      },
    });

    out.push({
      id: "show.runsIn",
      label: t("commandPalette.whatThisPaneRunsIn"),
      category: "Show",
      run: () => {
        const paneId = focusedPane();
        const backendId = paneId ? s.panes[paneId]?.backendId : null;
        void (backendId ? api.paneRunsIn(backendId, true) : Promise.resolve(null)).then(
          // The notice names no pane, so it is dropped where the focus moved on meanwhile.
          (seen) => focusedPane() === paneId && s.pushNotice(runsInNotice(seen)),
          (error: unknown) => s.pushNotice(t("commandPalette.tervinCouldNotAskWhat", { reason: describeError(error) })),
        );
      },
    });

    // Its own row rather than the generic keyboard one, for the glyph: it leads the untyped
    // Terminal group, and the design draws the `+` there.
    out.push({
      id: "tab.new",
      label: t("commandPalette.newTab"),
      category: "Workspace",
      icon: Plus,
      hint: chord("tab.new"),
      run: () => void runAction("tab.new", focusedPane()),
    });
    out.push({
      id: "pane.new",
      label: t("commandPalette.newPane"),
      category: "Workspace",
      icon: Plus,
      hint: chord("pane.new"),
      run: onNewPane,
    });
    // The same pane `⌘D` produces, down to the default terminal profile: a split from
    // the palette and a split from the keyboard opening different terminals would be
    // one feature with two answers. Read when the row runs rather than when the list was
    // built, so the directory is the focused pane's as it is now.
    const freshPane = () => {
      const now = useWorkspace.getState();
      const profile = defaultPaneFields(now);
      const cwd = newPaneCwd(now);
      return {
        id: crypto.randomUUID(),
        title: "Shell",
        ...profile,
        cwd,
        fallbackCwd: profile.cwd === cwd ? undefined : now.environment?.project_root,
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      };
    };
    // Discoverable here as well as in the Deck, because until now the only way to
    // start a Thread was to notice the Send button had renamed itself.
    out.push({
      id: "thread.new",
      label: t("commandPalette.newThread"),
      category: "Agents",
      hint: chord("thread.new"),
      run: () => {
        s.startNewThread();
        s.setSurface("agents");
      },
    });
    // One row per Thread this window holds, hinted with the Role its launch recorded (spec 005
    // T023): the record's name, never a stand-in, so a Thread with none has no hint.
    for (const thread of Object.values(s.threads)) {
      out.push({
        id: `thread.open.${thread.id}`,
        label: t("commandPalette.openThread", { title: thread.title }),
        category: "Agents",
        hint: thread.role?.name,
        run: () => {
          // As the Agents row's own press: a row read back from the database has no events
          // until it is opened, and a Role filter that leaves this Thread out would hide it.
          if (thread.storedOnly) void s.openStoredThread(thread.id).catch((error) => s.pushNotice(describeError(error)));
          else s.setActiveThread(thread.id);
          if (s.agentsRoleFilter && s.agentsRoleFilter.id !== thread.role?.id) s.setAgentsRoleFilter(null);
          s.setSurface("agents");
        },
      });
      out.push({
        id: `thread.split.${thread.id}`,
        label: t("palette.threadInSplit", { title: thread.title }),
        category: "Agents",
        run: () => openThreadInSplit(thread.id),
      });
    }
    // One entry per named terminal, so opening a profile is a search rather than a
    // trip through Settings. Nothing is added when the user has none.
    for (const profile of s.terminalProfiles?.profiles ?? []) {
      out.push({
        id: `terminal.profile.${profile.id}`,
        label: t("commandPalette.newPane2", { name: profile.name }),
        category: "Terminal profiles",
        hint:
          s.terminalProfiles?.default_profile === profile.id
            ? t("commandPalette.defaultForNewPanes")
            : undefined,
        run: () => void s.launchTerminalProfile(profile.id),
      });
    }
    // One press, because a set holds no more than the settings history can put back (#1015).
    for (const set of settingsSets ?? []) {
      out.push({
        id: `settings.set.${set.name}`,
        label: t("palette.settingsSet", { name: set.name }),
        category: "Workspace",
        hint: isInForce(set) ? t("settings.sets.inUse") : undefined,
        run: () => s.pushNotice(switchToSet(set)),
      });
    }
    for (const set of variableSets) {
      out.push({
        id: `variables.${set.id}`,
        label: t("palette.variables", { name: set.name }),
        category: "Workspace",
        run: () => openWithVariables(set),
      });
    }
    out.push({
      id: "commands.history",
      group: "show",
      label: t("commandPalette.commandHistory"),
      category: "Workspace",
      hint: chord("commands.history"),
      run: () => s.setCommandHistory(true),
    });
    out.push({
      id: "commands.saved",
      group: "show",
      label: t("commandPalette.savedCommands"),
      category: "Workspace",
      hint: chord("commands.saved"),
      run: () => s.setSavedCommands(true),
    });
    out.push({
      id: "prompts.saved",
      group: "show",
      label: t("palette.savedPrompts"),
      category: "Agents",
      run: () => s.setSavedPrompts(true),
    });
    out.push({
      id: "webpage.attach",
      group: "show",
      label: t("webpage.label"),
      category: "Agents",
      run: () => s.setWebPage(true),
    });
    out.push({
      id: "agentsmd.ask",
      group: "show",
      label: t("agentsmd.ask"),
      category: "Agents",
      run: () => void askForAgentsMd(),
    });
    // The route to the committed `.tervin/`. It is here and not on a chord or a button
    // because opening a project deliberately does not put this in front of anyone: the
    // notice rail says the directory exists, and this is what that sentence points at.
    // Named with the directory so searching for either word finds it.
    out.push({
      id: "project.directory",
      group: "show",
      // No clause after the name explaining what the directory holds: the panel this
      // opens draws that in full, and a row is a name and a route.
      label: t("commandPalette.projectDirectoryTervin"),
      category: "Workspace",
      // No hint until the directory has actually been read. A row that said "found ·
      // not enabled" before anything was looked at would be reporting a state from
      // the fact that a store field is null.
      hint: !s.workspaceDir
        ? undefined
        : !s.workspaceDir.present
          ? t("commandPalette.thisProjectHasNone")
          : s.workspaceDir.consent.state === "given"
            ? t("commandPalette.enabled")
            : t("commandPalette.foundNotEnabled"),
      run: () => s.setWorkspaceDirOpen(true),
    });
    // The route to running a committed workflow, and the only one: a workflow is never
    // offered by a pane or started by opening a project. The hint counts what the
    // directory listing found rather than reading the files a second time, and stays
    // blank until it has been read, for the reason the row above gives.
    out.push({
      id: "workflows.open",
      group: "show",
      // "run a committed sequence" was also the wrong verb for this row: it opens the
      // panel, which is where the lines are read and consented to. Nothing here runs.
      label: t("palette.workflows"),
      category: "Workspace",
      hint: !s.workspaceDir
        ? undefined
        : workflowCount(s.workspaceDir) === 0
          ? t("commandPalette.thisProjectHasNone")
          : t("commandPalette.inTervin", { workspaceDir: workflowCount(s.workspaceDir) }) +
            (s.workspaceDir.consent.state === "given" ? "" : ` ${t("commandPalette.notEnabled")}`),
      run: () => s.setWorkflowsOpen(true),
    });
    // Notebooks, beside the workflows they share a directory with. A notebook is prose
    // with commands in it, so the label says both: someone looking for "the document
    // about the database" and someone looking for a command should find the same row.
    out.push({
      id: "notebooks.open",
      group: "show",
      label: t("palette.notebooks"),
      category: "Workspace",
      hint: !s.workspaceDir
        ? undefined
        : notebookCount(s.workspaceDir) === 0
          ? t("commandPalette.thisProjectHasNone")
          : t("commandPalette.inTervin", { workspaceDir: notebookCount(s.workspaceDir) }) +
            (s.workspaceDir.consent.state === "given" ? "" : ` ${t("commandPalette.readingOnly")}`),
      run: () => s.setNotebooksOpen(true),
    });
    // Labelled for what the list actually holds. "Paste history" alone would read as the
    // system pasteboard's, which is a list Tervin cannot see and does not keep.
    out.push({
      id: "paste.history",
      group: "show",
      label: t("palette.pasteHistory"),
      category: "Workspace",
      hint: chord("paste.history"),
      run: () => s.setPasteHistory(true),
    });
    out.push({
      id: "directory.jump",
      group: "show",
      label: t("commandPalette.jumpToADirectory"),
      category: "Workspace",
      hint: chord("directory.jump"),
      run: () => s.setDirectoryJump(true),
    });
    // The project root decides what the file index holds, what `@path` completes
    // against and where a Thread starts, and it is inferred at launch — an inference
    // that is wrong whenever the binary was started from a subdirectory. The top bar
    // used to carry this on the button showing the project; that button is now the
    // identity button and opens this palette, so this row is the route. Losing it
    // would have been invisible: nothing in the interface says the root is a guess.
    out.push({
      id: "project.open",
      label: t("commandPalette.openADifferentProject"),
      category: "Workspace",
      // How long a choice made here lasts, which is the one thing about this row a user
      // cannot find out anywhere else. Since spec 36 the root follows the focused pane's
      // directory, so opening a project decides it until that pane's directory decides
      // otherwise — and a hint that printed only the path said the opposite by omission.
      //
      // Instead of the path rather than beside it, because the column is 220px and the
      // path already fills it: both claims on one line truncates the sentence away and
      // takes the end of the path with it. Nothing is lost from the interface — the
      // identity button that opens this palette shows the same root on its face and the
      // absolute path in its tooltip.
      hint: t("commandPalette.untilTheFocusedPaneMoves"),
      run: () => void chooseProject(s),
    });
    // Also the last two entries of the top bar's overflow menu, which was removed
    // when Settings was promoted to a button beside it. `search.open` acts on a pane,
    // so the surface is switched first — asking to find something in the terminal
    // from the Review surface otherwise opens a search over a terminal nobody can see.
    out.push({
      id: "search.terminal",
      label: t("commandPalette.findInTerminal"),
      category: "Workspace",
      hint: chord("search.open"),
      // The keymap's own, which knows a pane that shows a file.
      run: () => {
        s.setSurface("terminal");
        runAction("search.open", focusedPaneOf(s));
      },
    });
    // Two of the four entries whose id is not the binding's id: the palette named these
    // before the keymap did. The lookup names the binding rather than the entry being
    // renamed to match — an entry id is the key React lists it under and the handle the
    // selection is read through, and renaming one to fix a hint would be moving a
    // second thing to fix a first. `BINDING_BY_ENTRY` records the same four for the two
    // questions a lookup here cannot answer: which chord the row is searched by, and
    // whether the keyboard rows below still owe this action a row of its own.
    out.push({
      id: "split.h",
      label: t("commandPalette.splitRight"),
      category: "Workspace",
      icon: Columns2,
      hint: chord("pane.split.right"),
      run: () => s.splitFocusedPane("row", freshPane()),
    });
    out.push({
      id: "split.v",
      label: t("commandPalette.splitDown"),
      category: "Workspace",
      hint: chord("pane.split.down"),
      run: () => s.splitFocusedPane("column", freshPane()),
    });
    for (const [id, label, forward] of [
      ["pane.undo", t("commandPalette.undoLayoutChange"), false],
      ["pane.redo", t("commandPalette.redoLayoutChange"), true],
    ] as const) {
      out.push({ id, label, category: "Workspace", hint: chord(id), run: () => stepPaneLayout(forward) });
    }
    out.push({
      id: "pane.zoom",
      label: t("commandPalette.zoomPane"),
      category: "Workspace",
      hint: chord("pane.zoom"),
      run: () => s.toggleZoom(),
    });
    // Reachable without the chord, and labelled for the state it is in: "Broadcast" on a
    // row that switches it off would be a control whose label describes what is already
    // true. The store does the deciding and the saying — a mode that writes into shells
    // you are not looking at cannot be disclosed on the keyboard path and silent here.
    out.push({
      id: "input.broadcast",
      label: s.broadcast ? t("palette.broadcast.stop") : t("palette.broadcast.start"),
      category: "Workspace",
      hint: chord("input.broadcast"),
      run: () => {
        if (!s.broadcast) s.setSurface("terminal");
        s.toggleBroadcast();
      },
    });
    // The one way in for a pane that is left out by rule (spec 051, US9): offered on the pane
    // in focus and no other, so the row cannot name a pane the person is not looking at.
    const addable = focusedPaneOf(s);
    if (
      s.broadcast &&
      addable !== null &&
      !s.panes[addable]?.content &&
      !s.broadcast.paneIds.includes(addable)
    ) {
      out.push({
        id: "input.broadcast.add",
        label: t("palette.broadcast.add"),
        category: "Workspace",
        run: () => s.addToBroadcast(addable),
      });
    }
    // Panes elsewhere (#1007), each named in full in the row that adds it.
    for (const choice of broadcastChoices(s)) {
      out.push({
        id: `input.broadcast.${choice.id}`,
        label: choice.label,
        category: "Panes",
        typedOnly: true,
        wraps: true,
        run: () => takeBroadcastChoice(useWorkspace, choice),
      });
    }
    // Spec 012 US5. No hint naming the Block: which one was last is read at the press.
    if (addable !== null) {
      out.push({
        id: "task.fromBlock",
        label: t("palette.makeTask"),
        category: "Workspace",
        run: () => void makeTaskFromPane(addable),
      });
    }
    // Labelled for what it does next, like Broadcast above it, and it runs the store's
    // rule rather than flipping the flag here — so the surface where the inspector
    // cannot act says so from this row exactly as it does from the chord.
    out.push({
      id: "inspector.toggle",
      group: "show",
      label: s.inspectorOpen ? t("commandPalette.hideTheContextInspector") : t("commandPalette.showTheContextInspector"),
      category: "Workspace",
      run: () => s.toggleInspector(),
    });
    // The presets, from the one table the pane menu reads too. "Panes" rather than the
    // "Layout" rows below, which are saved arrangements opened beside the tabs: these
    // rearrange the panes already open, and every shell in them keeps running.
    for (const preset of ARRANGE_PRESETS) {
      out.push({
        id: `arrange.${preset.id}`,
        label: t("commandPalette.arrangePanes", { label: preset.label }),
        category: "Panes",
        run: () => {
          s.setSurface("terminal");
          s.arrangeTab(preset.id);
        },
      });
    }
    // The keyboard's way to do what dropping the focused pane on a tab in the strip does:
    // one row per other tab, under the name the strip shows it by.
    {
      const paneId = focusedPane();
      for (const tab of stripTabs(s)) {
        if (paneId === null || tab.id === s.activeTabId || !tab.root) continue;
        out.push({
          id: `pane.totab.${tab.id}`,
          label: t("commandPalette.movePaneToTab", { tabDisplayTitle: tabDisplayTitle(tab, s.panes) }),
          category: "Panes",
          run: () => s.movePaneToTab(paneId, tab.id),
        });
      }
    }
    out.push({
      id: "pane.swap",
      label: t("commandPalette.swapPaneWithNext"),
      category: "Workspace",
      hint: chord("pane.swap"),
      run: () => s.swapFocusedPane(),
    });
    out.push({
      id: "pane.detach",
      label: t("commandPalette.detachPaneToNewTab"),
      category: "Workspace",
      hint: chord("pane.detach"),
      run: () => {
        // The focused pane of the active tab, which is the pane every other entry here
        // acts on. `detachPane` answers for itself when there is nothing to move.
        const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId;
        if (paneId) s.detachPane(paneId);
      },
    });
    // To a window that is open. To a new one is an action, so it has its row further down (#980).
    const movedTab = frontTab(s);
    const movedFrom = s.tabs.find((tab) => tab.id === s.activeTabId);
    const movedPane = focusedPane();
    for (const other of windows) {
      const window = windowName(other);
      if (movedTab) {
        out.push({
          id: `tab.window.${other.label}`,
          label: t("windowMove.tab.to", { window }),
          category: "Workspace",
          run: () => void sendToWindow([{ tabId: movedTab.id }], other.label),
        });
      }
      // The only pane of a tab is the tab, which the row above moves with its name.
      if (movedPane && movedFrom?.root && (movedFrom.aside || listPanes(movedFrom.root).length > 1)) {
        out.push({
          id: `pane.window.${other.label}`,
          label: t("windowMove.pane.to", { window }),
          category: "Workspace",
          run: () => void sendToWindow([{ paneId: movedPane }], other.label),
        });
      }
    }
    // Surfaces, so every one is reachable from the keyboard. `SURFACES` is the
    // switcher's own list rather than a second copy of it: the copy that stood here had
    // four members to the switcher's five, and the missing one was History — bound to
    // ⌘5, listed in the nav, dispatched by `runAction`, and unfindable in the one
    // surface whose whole job is to find things.
    for (const surface of SURFACES) {
      out.push({
        id: `surface.${surface.id}`,
        label: t("commandPalette.goTo2", { label: surface.label }),
        // The design's words in the menu: the place's name, and History says what it holds.
        menuLabel: surface.id === "history" ? t("commandPalette.historyCommandsRunsAndDecisions") : surface.label,
        category: "Surface",
        icon: SIDEBAR_PLACES.has(surface.id) ? NAV_ICONS[surface.id] : Ellipsis,
        // Settings' one default chord is ⌘, and it is `settings.open`'s; drawn here too,
        // because a person reading "Go to Settings" is looking for the key that does it.
        hint: chord(`surface.${surface.id}`) ?? (surface.id === "settings" ? chord("settings.open") : undefined),
        run: () => s.setSurface(surface.id),
      });
    }
    // The four surfaces spec 048 folded into Board and History, each under the name it
    // had, opening the view it became. A search for "ledger" or "runs" still finds it.
    out.push({ id: "view.requests", label: t("commandPalette.requestsTervinMade"), category: "Surface", hint: t("commandPalette.inDiagnostics"), typedOnly: true, run: () => s.showRequests() });
    out.push({ id: "view.specs", label: t("commandPalette.specs"), category: "Surface", hint: t("commandPalette.onTheBoard"), typedOnly: true, run: () => s.showBoard("specs") });
    out.push({ id: "view.runs", label: t("commandPalette.runs"), category: "Surface", hint: t("commandPalette.inHistory"), typedOnly: true, run: () => s.showHistory("runs") });
    out.push({ id: "view.review.graph", label: t("commandPalette.commitGraph"), category: "Surface", hint: t("commandPalette.inReview"), typedOnly: true, run: () => s.showReview("graph") });
    out.push({ id: "view.review.commit", label: t("commandPalette.commitAndPush"), category: "Surface", hint: t("commandPalette.inReview"), typedOnly: true, run: () => s.showReview("commit") });
    out.push({ id: "view.review.compare", label: t("commandPalette.compareWithABranchOr"), category: "Surface", hint: t("commandPalette.inReview"), typedOnly: true, run: () => s.showReview("compare") });
    out.push({ id: "view.review.pull", label: t("commandPalette.openAPullRequestFrom"), category: "Surface", hint: t("commandPalette.inReview"), typedOnly: true, run: () => s.showReview("pull") });
    out.push({
      id: "view.review.blame",
      label: t("commandPalette.blameAFile"),
      category: "Surface",
      hint: t("commandPalette.inReview"),
      typedOnly: true,
      run: () => s.showReview("blame", { root: null, path: s.reviewFile }),
    });
    out.push({ id: "view.review.stashes", label: t("commandPalette.stashes"), category: "Surface", hint: t("commandPalette.inReview"), typedOnly: true, run: () => s.showReview("stashes") });
    out.push({ id: "view.review.rebase", label: t("commandPalette.rebaseABranch"), category: "Surface", hint: t("commandPalette.inReview"), typedOnly: true, run: () => s.showReview("rebase") });
    out.push({ id: "view.review.checkpoints", label: t("commandPalette.checkpoints"), category: "Surface", hint: t("commandPalette.inReview"), typedOnly: true, run: () => s.showReview("checkpoints") });
    out.push({ id: "view.review.launchpad", label: t("commandPalette.launchpad"), category: "Surface", hint: t("commandPalette.inReview"), typedOnly: true, run: () => s.showReview("launchpad") });
    out.push({
      id: "view.decisions",
      label: t("commandPalette.decisionsTheLedger"),
      category: "Surface",
      typedOnly: true,
      hint: t("commandPalette.inHistory"),
      run: () => s.showHistory("decisions"),
    });
    // The features the design does not draw and the top bar and rail used to reach. Each
    // is a row here so that removing a control was never removing a capability.
    out.push({
      id: "view.prompts",
      label: t("commandPalette.promptHistory"),
      category: "Show",
      hint: t("commandPalette.inHistory"),
      run: () => s.showHistory("prompts"),
    });
    out.push({
      id: "ledger.seal",
      label: t("commandPalette.checkTheLedgersSeal"),
      category: "Show",
      // Opens the view the Check button is on: the check reads every row and says what
      // it found there, and a notice is too small to hold that.
      hint: t("commandPalette.inHistoryDecisions"),
      run: () => s.showHistory("decisions"),
    });
    out.push({
      id: "terminal.threads",
      label: s.threadsColumnOpen ? t("commandPalette.hideTheThreadsColumn") : t("commandPalette.showTheThreadsColumn"),
      category: "Show",
      run: () => {
        s.setSurface("terminal");
        toggleTerminalColumn("threads");
      },
    });
    out.push({
      id: "terminal.agents",
      label: s.agentsPanelPinned ? t("commandPalette.hideThePinnedAgentsPanel") : t("commandPalette.showThePinnedAgentsPanel"),
      category: "Show",
      hint: chord("inspector.toggle"),
      run: () => {
        s.setSurface("terminal");
        s.setAgentsPanel(!s.agentsPanelPinned);
      },
    });
    out.push({
      id: "review.repository",
      label: s.repositoryColumnOpen
        ? t("commandPalette.hideTheRepositoryBesideReview")
        : t("commandPalette.showTheRepositoryBesideReview"),
      category: "Show",
      hint: t("commandPalette.branchUpstreamAndAnyRebase"),
      run: () => {
        s.setSurface("review");
        s.setRepositoryColumn(!s.repositoryColumnOpen);
      },
    });
    out.push({
      id: "terminal.dock",
      label: s.graphDockOpen ? t("commandPalette.hideTheAgentGraphDock") : t("commandPalette.showTheAgentGraphDock"),
      category: "Show",
      run: () => {
        s.setSurface("terminal");
        toggleTerminalColumn("dock");
      },
    });
    out.push({
      id: "graph.code",
      label: t("commandPalette.showTheCodeMap"),
      category: "Show",
      // Opening it lists the root and nothing else; a source is read when its row is pressed.
      hint: t("commandPalette.theGraphSurfacesCodeView"),
      run: () => s.showGraph("code"),
    });
    out.push({
      id: "sidebar.width",
      label: s.railExpanded ? t("commandPalette.collapseTheSidebarToIcons") : t("commandPalette.expandTheSidebar"),
      category: "Show",
      // Below 1000px of window the sidebar is the rail whatever this says.
      hint: t("commandPalette.inAWindow1000pxOr"),
      run: () => s.setRailExpanded(!s.railExpanded),
    });
    out.push({
      id: "keyhints.toggle",
      label: s.appearance.keyHints ? t("commandPalette.hideTheKeyboardHints") : t("commandPalette.showTheKeyboardHints"),
      category: "Show",
      run: () => s.setAppearance({ keyHints: !s.appearance.keyHints }),
    });
    // Three that live in Settings and have no route of their own to a section, so the row
    // says where it lands.
    for (const [id, label] of [
      ["settings.quick", t("commandPalette.quickTerminalItsChordIn")],
      ["settings.triggers", t("commandPalette.triggersInSettings")],
      ["settings.palettes", t("commandPalette.terminalPalettesAndTheirEditor")],
    ] as const) {
      out.push({ id, label, category: "Show", run: () => s.setSurface("settings") });
    }
    out.push({ id: "notices.past", label: t("palette.notices.past"), category: "Show", run: showPastNotices });
    if (mutes) {
      const project = folderName(mutes.open);
      out.push({
        id: "notices.project",
        label: t(mutes.openMuted ? "palette.notices.unmute" : "palette.notices.mute", { project }),
        category: "Show",
        run: () => void muteProject(mutes.open, !mutes.openMuted),
      });
    }
    // One row per tab, under the name the strip shows it under rather than `tab.title`:
    // a tab wears the OSC title of the pane it is focused on, so a palette offering
    // "Shell" while the strip beside it reads "vim" would be naming a different tab.
    //
    // The surface is switched first, for the reason "Find in terminal" above switches
    // — the strip and its panes are zone 3 of the terminal surface, and a tab activated
    // from Review would be a selection nobody can see.
    //
    // The tab already in front gets no row. It is where the user is standing, and it is
    // the one row in the palette that could not change anything.
    const activeTab = frontTab(s);
    const spaces = spacesInUse(s);
    for (const tab of s.tabs) {
      if (tab.id === activeTab?.id || tab.aside) continue;
      const space = spaces.length > 1 && spaces.find((one) => one.id === tab.space);
      out.push({
        // Not `tab.${tab.id}`: an entry id is also how the keyboard rows below decide
        // which bindings are already offered, and `tab.close` is one of them.
        id: `tab.switch.${tab.id}`,
        label: tabDisplayTitle(tab, s.panes),
        category: "Tab",
        // What is in it, which is the only thing that tells two tabs of the same name
        // apart from here. A tab between being created and getting its first pane holds
        // none, and says so rather than being left without a hint.
        hint: `${plural(tab.root ? listPanes(tab.root).length : 0, "pane")}${space ? ` · ${space.name}` : ""}`,
        run: () => {
          s.setSurface("terminal");
          s.setActiveTab(tab.id);
        },
      });
    }
    // Renaming the tab that is in front, which until now had exactly one route and it
    // was a double-click nothing named. Two doors were added at once and this is the
    // second: the strip's own context menu is the one a pointer finds, and this is the
    // one a search finds — the palette is where somebody who does not know a feature
    // exists goes looking for it, so a capability that is only a gesture is a capability
    // that is only discovered by accident.
    //
    // The active tab, and not one row per tab. Renaming a tab you are not looking at is a
    // name typed against a label you cannot see, and the strip's own menu already reaches
    // any tab the pointer can.
    if (activeTab) {
      out.push({
        id: "tab.rename",
        label: t("commandPalette.renameTab"),
        category: "Tab",
        // What it is called now, so the row says which tab it lands on without a second
        // sentence — the strip may be off screen behind another surface.
        hint: tabDisplayTitle(activeTab, s.panes),
        // Empty on purpose: a row carrying an `ask` is answered rather than run, and
        // there is nothing this could do without the name.
        run: () => {},
        ask: {
          // The last sentence is the way out of a pin, and it names the *other* route on
          // purpose: `answerAsk` refuses an empty answer, so this box cannot be the
          // undo — and a prompt that offered one here would be describing a keystroke
          // that does nothing. A control with no undo is one people stop using, so the
          // undo has to be written down; it just has to be written down truthfully.
          prompt:
            t("commandPalette.thisTabTakesTheName"),
          placeholder: t("commandPalette.newNameForThisTab"),
          answered: (name) => {
            s.setSurface("terminal");
            s.renameTab(activeTab.id, name);
          },
        },
      });
    }
    // A tab group from the keyboard (#935): the tab menu's own rows for the tab in front, and the
    // strip's collapse control for each group. Typed only, so the untyped menu keeps its places.
    const groups = [...new Set(stripTabs(s).flatMap((tab) => (tab.group ? [tab.group] : [])))];
    // Read from the group's first tab, as the strip draws it.
    const isCollapsed = (group: string) => !!stripTabs(s).find((tab) => tab.group === group)?.groupCollapsed;
    const groupRow = (id: string, label: string, act: () => void, ask?: Ask) =>
      tabRow(`group.${id}`, label, act, ask);
    const tabRow = (id: string, label: string, act: () => void, ask?: Ask) =>
      out.push({
        id: `tab.${id}`,
        label,
        category: "Tab",
        typedOnly: true,
        run: () => {
          // The strip is the terminal surface's, so a change made from Review would be unseen.
          s.setSurface("terminal");
          act();
        },
        ...(ask ? { ask } : {}),
      });
    if (activeTab) {
      groupRow("new", t("palette.group.new"), () => {}, {
        prompt: t("palette.group.prompt"),
        placeholder: t("palette.group.placeholder"),
        answered: (name) => {
          s.setSurface("terminal");
          s.setTabGroup(activeTab.id, name);
        },
      });
      for (const group of groups) {
        if (group === activeTab.group) continue;
        groupRow(`join.${group}`, t("palette.group.join", { group }), () => s.setTabGroup(activeTab.id, group));
      }
      // The tab menu's other rows (#975).
      tabRow("pin", t(activeTab.pinned ? "palette.tab.unpin" : "palette.tab.pin"), () =>
        s.setTabsPinned([activeTab.id], !activeTab.pinned),
      );
      tabRow("mute", t(activeTab.muted ? "palette.tab.unmute" : "palette.tab.mute"), () =>
        s.setTabsMuted([activeTab.id], !activeTab.muted),
      );
      const together = actingOn(activeTab.id);
      if (together.length > 1) {
        const n = together.length;
        tabRow("closePicked", t("palette.tab.closePicked", { n }), () => requestCloseTabs(together));
        tabRow("groupPicked", t("palette.tab.groupPicked", { n }), () => {}, {
          prompt: t("palette.group.prompt"),
          placeholder: t("palette.group.placeholder"),
          answered: (name) => {
            s.setSurface("terminal");
            for (const id of together) s.setTabGroup(id, name);
          },
        });
      }
      if (stripTabs(s).some((tab) => !tab.pinned && tab.id !== activeTab.id)) {
        tabRow("closeOthers", t("palette.tab.closeOthers"), () => closeOtherTabs([activeTab.id]));
      }
      const at = folderOf(activeTab);
      if (at) {
        const folder = folderName(at.folder);
        for (const colour of FOLDER_COLOURS.filter((c) => c !== at.colour)) {
          tabRow(`folder.${colour}`, t("palette.tab.folderColour", { folder, colour }), () =>
            colourFolder(at.folder, colour),
          );
        }
        if (at.colour) tabRow("folder.none", t("palette.tab.folderNone", { folder }), () => colourFolder(at.folder, null));
      }
      if (activeTab.group) groupRow("leave", t("palette.group.leave"), () => s.setTabGroup(activeTab.id, ""));
    }
    for (const group of groups) {
      const collapsed = isCollapsed(group);
      groupRow(`collapse.${group}`, t(collapsed ? "palette.group.expand" : "palette.group.collapse", { group }), () =>
        s.setGroupCollapsed(group, !collapsed),
      );
      groupRow(`goto.${group}`, t("palette.group.goto", { group }), () =>
        s.setActiveTab(stripTabs(s).find((tab) => tab.group === group)!.id),
      );
    }
    // Spaces (#930): going to one, renaming this one, and moving the tab in front to another. New
    // space, float and dock are the keymap's own rows.
    const here = spaceHere(s);
    for (const space of spaces) {
      if (spaces.length < 2 || space.id === here) continue;
      const name = space.name;
      tabRow(`space.go.${space.id}`, t("palette.space.go", { name }), () => goToSpace(useWorkspace, space.id));
      if (activeTab) {
        tabRow(`space.move.${space.id}`, t("palette.space.move", { name }), () =>
          moveTabsToSpace(useWorkspace, actingOn(activeTab.id), space.id),
        );
      }
    }
    if (activeTab && stripTabs(s).length > 1) {
      tabRow("space.moveNew", t("palette.space.moveNew"), () =>
        moveTabsToSpace(useWorkspace, actingOn(activeTab.id), null),
      );
    }
    if (here && spaces.length > 1) {
      tabRow("space.rename", t("palette.space.rename"), () => {}, {
        prompt: t("palette.space.prompt"),
        placeholder: t("palette.space.placeholder"),
        answered: (name) => renameSpace(useWorkspace, here, name),
      });
    }
    const others = groups.filter((group) => group !== activeTab?.group && !isCollapsed(group));
    if (others.length > 0) {
      groupRow("collapse-others", t("palette.group.collapseOthers"), () => {
        for (const group of others) s.setGroupCollapsed(group, true);
      });
    }
    // Naming the pane the keyboard is in. `setPaneTitle` was in the store with no
    // interface behind it at all, so the well's header read `pane 1` for as long as the
    // pane existed and there was no way to say otherwise.
    //
    // A row here as well as the pane's own context menu, and for the same reason the tab
    // has both: the menu is what a pointer finds and this is what a search finds. It runs
    // rather than asking, because the field it opens is *in the pane's header* — the name
    // belongs beside the thing it names, and typing it here would be typing a label into
    // a box that is about to close over the header it lands on.
    {
      const paneId = focusedPane();
      if (paneId !== null) {
        out.push({
          id: "pane.rename",
          label: t("commandPalette.renamePane"),
          category: "Tab",
          // What it is called now, which is the ordinal until somebody has named it.
          hint: s.panes[paneId]?.name ?? t("commandPalette.inTheWellsHeader"),
          run: () => {
            // The header is on the terminal surface, so a rename opened from Review
            // would put a field somewhere nobody can see.
            s.setSurface("terminal");
            s.setRenamingPane(paneId);
          },
        });
      }
    }
    // Layout modes, which are surfaces with zone 4 arranged: a row here is the whole of
    // what a mode is. They sit beside the Surface rows rather than replacing them because
    // they are not the same request — "Go to Review" leaves the inspector however the
    // user left it, and Review Desk is the arrangement. The category column says which is
    // which, and the hint says what the row will do before it is pressed.
    for (const mode of LAYOUT_MODES) {
      out.push({
        id: `layout.${mode.id}`,
        label: mode.label,
        category: "Layout",
        hint: mode.hint,
        run: () => s.applyLayoutMode(mode),
      });
    }
    // Saved arrangements — the launch configurations the Connections panel lists — under
    // their own category, because they are not the three modes above: a mode arranges the
    // window that is open, and one of these opens tabs and panes beside it.
    //
    // Opened through the store's own `openLayout`, so the palette and the panel cannot
    // end up restoring one differently. A profile this machine no longer has is named by
    // `openLayout` itself as a notice, which is why this row does not repeat the check.
    // A row `refreshLayouts` could not read is deliberately absent: the panel is where
    // those are named and where the offer to save the arrangement again is, and a
    // palette row for one could only fail after it had been pressed.
    //
    // The project the window is in lists its own first, and each row says whose it is
    // (spec 051, US7). Each opens beside the tabs; "Replace this tab with" is the second
    // row Q4 asked for, offered only to a search so the list is not doubled, and it asks
    // before anything ends.
    const projectRoot = s.environment?.project_root ?? null;
    for (const config of currentProjectFirst(s.layouts?.configurations ?? [], projectRoot)) {
      // The count, and the project. The panel says "3 panes in 2 tabs", and that sentence
      // is the panel's — a second copy of it here is a second thing to keep true.
      const hint = [projectName(config.projectRoot), plural(config.panes.length, "pane")]
        .filter(Boolean)
        .join(" · ");
      out.push({
        id: `arrangement.${config.id}`,
        label: config.name,
        category: "Arrangement",
        hint,
        run: () => s.openLayout(config),
      });
      // It opens after its questions, beside: Cancel there must not have ended a tab.
      if (asksFirst(config)) continue;
      out.push({
        id: `arrangement.replace.${config.id}`,
        label: t("commandPalette.replaceThisTabWith", { name: config.name }),
        category: "Arrangement",
        hint,
        typedOnly: true,
        run: () => {
          s.setSurface("terminal");
          requestReplaceTab(config);
        },
      });
    }
    // The tab in front as a layout of its own, under the project the window is in. The
    // commands a pane types are the Connections panel's form; this saves the shape.
    if (activeTab?.root) {
      out.push({
        id: "arrangement.savetab",
        label: t("commandPalette.saveThisTabAsA"),
        category: "Arrangement",
        hint: tabDisplayTitle(activeTab, s.panes),
        run: () => {},
        ask: {
          prompt: t("commandPalette.theTabsAndPanesOf"),
          placeholder: t("commandPalette.nameForThisLayout"),
          answered: (name) => void s.saveLayout(name, {}, activeTab.id),
        },
      });
    }
    // Background work, mirrored from the host's registry.
    //
    // The row opens the Deck, where the Background group draws it with its state, its
    // clock and whatever the source counted. That is the whole of what a task row can
    // offer: `Tasks` in `crates/tervin-app/src/tasks.rs` has `start`, `succeeded` and
    // `failed` and no cancel, so a row that offered to stop one would be offering a
    // capability the host does not have.
    for (const task of s.tasks) {
      out.push({
        id: `task.${task.id}`,
        label: task.title,
        category: "Task",
        // The host's own word for the state, not a rephrasing of it: a state this build
        // does not know the name of still reads as whatever the host called it.
        hint: task.state,
        run: () => s.setSurface("agents"),
      });
    }
    // The list of every binding, reachable from the surface people already open when
    // they cannot remember one.
    //
    // Under Help, because it is the only document Tervin ships and this is the palette's
    // whole answer to the spec's help source: there is no article corpus to search —
    // `MarkdownView` renders files a project committed, and a project's instructions
    // live inside Settings — so the honest shape is this row and the sentence in the
    // empty state below, rather than a Help category with nothing behind it.
    out.push({
      id: "keybindings.reference",
      label: t("commandPalette.keyboardReference"),
      category: "Help",
      hint: chord("keybindings.reference"),
      run: () => s.setReference(true),
    });
    out.push({
      id: "help.welcome",
      label: t("commandPalette.welcomeToTervin"),
      category: "Help",
      run: () => s.setWelcome(true),
    });
    out.push({
      id: "settings",
      label: t("commandPalette.openSettings"),
      category: "Workspace",
      group: "goto",
      // One of the four ids the keymap spells differently; `BINDING_BY_ENTRY` is where
      // the gap is recorded, and this lookup is what it is recorded for.
      //
      // Settings is a surface now, so the Go to rows above already carry it under its
      // own name and its own chord. This row stays because it is the verb: somebody
      // typing "open settings" is looking for the panel rather than for a place, and a
      // palette that answered one spelling and not the other would be a search that
      // depends on which noun a person reached for.
      hint: chord("settings.open"),
      run: () => s.setSurface("settings"),
    });
    // The one piece of background work the interface can ask for. Its button was in the
    // Tasks surface's header and came here when that surface was retired: the walk has no
    // surface of its own, the row it produces is drawn by the Deck's background section,
    // and the palette is where a verb with no home belongs. Losing the control would have
    // left a registered command nothing could reach.
    //
    // Not refused while a walk is running: a second walk is a legitimate thing to want
    // after changing branches.
    out.push({
      id: "index.rebuild",
      label: t("commandPalette.rebuildTheFileIndex"),
      category: "Workspace",
      run: () => {
        void api.pathIndexRebuild().catch((error: unknown) => {
          // Said once, in the notice rail, because the walk it describes produced no
          // row: a rejected `invoke` never reached the task producer, so there is
          // nothing in the Deck for a reader to find the failure on. A walk that
          // *starts* and fails reports itself, as a failed row with its reason.
          s.pushNotice(t("tasks.reindex.failed", { error: describeError(error) }));
        });
      },
    });
    // Agent profiles: this is the fast path for switching account or install.
    for (const profile of s.agents?.profiles ?? []) {
      out.push({
        id: `agent.${profile.id}`,
        label: t("commandPalette.agent", { name: profile.name }),
        category: "Agents",
        hint: profile.badge ?? profile.runtime_id,
        run: () => s.setActiveProfile(profile.id),
      });
    }

    // One row per file this project committed to `.tervin/`, so a workflow somebody wrote
    // down in the repository is reachable by its own name rather than only by remembering
    // that a panel lists it.
    //
    // Read from the listing already in the store rather than from the file index: that
    // index walks with `.hidden(true)`, so `.tervin/` is invisible to `pathComplete` and
    // to the file rows below by construction, and a query aimed there would come back
    // empty without saying why.
    //
    // **Activating one opens it and sends nothing to a pane.** That is the picker rule —
    // every other row in every picker types its text at the prompt with no Return —
    // and it matters most here, because a palette row that submitted a multi-step
    // sequence would be the most dangerous control in the product and would sit two
    // characters of fuzzy match from an empty query. The panel is where the rendered
    // lines are shown and where consent to them is given.
    //
    // The directory's other two members are deliberately not rows, and the reason is that
    // neither has a surface to open. A committed layout is spec 05's and nothing takes one
    // by name; a committed `commands.toml` is listed by the project-directory panel and is
    // *not* in the saved-commands store, so a row for one could only open a panel that
    // does not know about it.
    for (const entry of s.workspaceDir?.entries ?? []) {
      const enabled = s.workspaceDir?.consent.state === "given";
      if (entry.member === "workflow") {
        out.push({
          id: `workflow.${entry.path}`,
          label: entry.name,
          category: "Workflow",
          // Counted as command lines rather than as steps: discovery does not carry which
          // of the two formats the file is in, and a Warp workflow's `command:` is one
          // command however many lines it spans. "3 steps" against a Warp file would be
          // describing it in words its author never used.
          hint:
            plural(entry.commands.length, "command line") + (enabled ? "" : ` ${t("commandPalette.notEnabled")}`),
          run: () => s.setWorkflowsOpen(true, entry.path),
        });
      } else if (entry.member === "notebook") {
        out.push({
          id: `notebook.${entry.path}`,
          label: entry.name,
          category: "Notebook",
          // "reading only" rather than "not enabled", as the panel row above says it: a
          // notebook opens either way, and it is running a cell of one that is gated.
          hint:
            (entry.commands.length === 0
              ? t("commandPalette.noRunnableCells")
              : plural(entry.commands.length, "cell")) + (enabled ? "" : ` ${t("commandPalette.readingOnly")}`),
          run: () => s.setNotebooksOpen(true, entry.path),
        });
      }
    }

    // The same row for a workflow an extension adds (spec 058). It opens the panel too, which
    // reads the extension again before it draws a line.
    for (const extension of s.extensions) {
      if (extension.problem !== null) continue;
      for (const file of extension.files) {
        if (file.adds !== "workflow") continue;
        const path = `${EXTENSION_HANDLE}${extension.id}/${file.path}`;
        out.push({
          id: `workflow.${path}`,
          label: file.name ?? file.path,
          category: "Workflow",
          hint: `${t("extensions.from", { id: extension.id })} · ${plural(file.commands.length, "command line")}`,
          run: () => s.setWorkflowsOpen(true, path),
        });
      }
    }

    // Recent Blocks, so a command can be found and re-run without leaving the
    // keyboard.
    for (const block of s.blocks.slice(0, 60)) {
      // Nor what a shell inside a pane said it ran, which was no command of this machine's (#994).
      if (!block.command || isFarBlock(block)) continue;
      out.push({
        id: `block.${block.id}`,
        label: block.command,
        category: "History",
        // A command line, so it is set in the face a command line is read in.
        mono: true,
        hint: block.status,
        run: () => fill(block.command),
      });
    }

    // Shell aliases are runnable things too, shown with what they expand to.
    for (const [name, expansion] of Object.entries(s.environment?.aliases.aliases ?? {})) {
      out.push({
        id: `alias.${name}`,
        label: name,
        category: "Alias",
        mono: true,
        hint: expansion,
        run: () => fill(name),
      });
    }

    // The branches in the open project. Outside a repository `git_branches` answers
    // with none, and none is drawn as nothing at all — an empty vocabulary is not a
    // section that says it is empty, which is the shape History's host filter takes.
    //
    // The row **types `git switch` with no Return**, and nothing here calls git to check
    // anything out. That is the picker rule, and it is what makes a branch row safe to
    // sit two characters of fuzzy match from an empty query: switching branches under
    // uncommitted work is git's business to refuse or allow, and the Return that asks
    // for it is not one Tervin sends.
    for (const branch of branches) {
      out.push({
        id: `branch.${branch.name}`,
        label: branch.name,
        category: "Branch",
        mono: true,
        hint: branchHint(branch),
        // Quoted: a branch name is `refs/heads/` minus the prefix and holds slashes,
        // spaces and quotes as readily as any other string a person types.
        run: () => fill(`git switch ${shellQuote(branch.name)}`),
      });
    }
    // The recent commits, found by their subject — which is what somebody looking for
    // one remembers, rather than the sha they then have to go and find.
    for (const commit of commits) {
      out.push({
        id: `commit.${commit.sha}`,
        label: commit.subject,
        category: "Commit",
        hint: commitHint(commit),
        // The short sha is hex, so unlike the branch name above there is nothing here
        // for `shellQuote` to protect.
        run: () => fill(`git show ${commit.short_sha}`),
      });
    }

    // Saved connections: Tervin's own names for the connections the user opens. The
    // hint is the command the host resolved when the list was read, which is the
    // Connections panel's own promise — a row shows what it will run before it runs —
    // and it is the same string that panel draws, from the same read.
    //
    // Opened through the store, so this row and that panel's row cannot open one saved
    // connection two different ways.
    for (const entry of saved) {
      out.push({
        id: `connection.${entry.profile.id}`,
        label: entry.profile.label,
        category: "Connection",
        hint: [entry.spec.program, ...entry.spec.args].join(" "),
        run: () => s.launchConnectionProfile(entry),
      });
    }
    // Hosts from the user's own `~/.ssh/config`, which are not saved connections:
    // nothing here was named or stored by Tervin, and the hint is the machine the alias
    // reaches, in the Connections panel's own spelling of it.
    //
    // A `Host *.internal` entry is a pattern rather than a machine — it exists to apply
    // options to whatever matches it, every other field is null, and `ssh '*.internal'`
    // resolves to nothing — so it is not offered as somewhere to connect.
    //
    // This opens a pane rather than filling one, and that is the opposite of the git
    // rows above on purpose. A connection is not a command line about the pane you are
    // in; it is a new pane, like the terminal-profile rows further up. And a typed
    // `ssh <alias>` could not be the same session: `session_manager` adds `-t` and the
    // one environment marker a hook on the far side reads, and neither survives being
    // written on a prompt — so a filled row would be a quietly lesser connection
    // wearing the same name as the panel's.
    for (const host of s.connections?.ssh_hosts ?? []) {
      if (host.is_pattern) continue;
      out.push({
        id: `ssh.${host.alias}`,
        label: host.alias,
        category: "SSH host",
        // The alias out of `~/.ssh/config`, which is what `ssh` itself takes as an
        // argument. Unlike the Connection rows above it, nothing here was named by Tervin.
        mono: true,
        hint: sshDetail(host),
        run: () => void s.openConnection({ kind: "ssh", alias: host.alias }, host.alias),
      });
    }

    // Every bound action the rows above do not already offer: twenty-six of them today,
    // from Close pane to Next block, which existed only as chords. Twenty-one the
    // window dispatches, and five that carry a sentence where a chord would go.
    //
    // Enumerated from `DEFAULT_BINDINGS` and resolved through the keymap, which is the
    // arrangement `KeyReference` uses and for the same reason: an action deliberately
    // unbound in Settings is absent from the keymap entirely, so enumerating the keymap
    // would drop exactly the actions whose only remaining route is this row.
    const offered = new Set(out.map((entry) => BINDING_BY_ENTRY[entry.id] ?? entry.id));
    for (const binding of DEFAULT_BINDINGS) {
      if (offered.has(binding.id) || NOT_A_PALETTE_ROW.has(binding.id)) continue;
      const status = ACTION_STATUS[binding.id];
      // What the row says instead of a chord, for an action the window does not
      // dispatch. `KeyReference` draws the same two cases and dims them; a palette row
      // is pressed rather than read, so this sentence is also what pressing it answers.
      // A missing status is treated as dispatchable, exactly as the reference sheet
      // treats it, and the decline below is what says so if it turns out not to be.
      const sentence =
        status === undefined || status.where === "window"
          ? null
          : status.where === "component"
            ? status.note
            : status.reason;
      out.push({
        id: binding.id,
        label: binding.label,
        category: "Keyboard",
        // One right-hand column, and which field fills it says what kind of row this is.
        // A dispatched action gets its chord in `hint` and is drawn muted; an action
        // nothing dispatches gets `reason`, drawn in the accent, which is the redesign's
        // mark for "this row is here to tell you something rather than to be pressed".
        // The text is the same either way — the shortened sentence — so a reader who was
        // looking at this before the redesign is looking at the same words now.
        hint: sentence === null ? chord(binding.id) : undefined,
        reason: sentence === null ? undefined : openingSentence(sentence),
        run: () => {
          if (sentence !== null) {
            // Said in full rather than dispatched. `runAction` has no case for any of
            // these, so calling it would be a row that closed the palette and did
            // nothing — and the hint beside the row is shortened to the column it sits
            // in, which is not enough of the reason to be an answer on its own.
            s.pushNotice(sentence);
            return;
          }
          // A terminal binding acts on the focused pane and the palette opens over every
          // surface, so the surface is switched first for the reason "Find in terminal"
          // above switches: otherwise ⌘K's action clears a pane nobody is looking at.
          if (binding.when === "terminal") s.setSurface("terminal");
          const pane = focusedPane();
          if (runAction(binding.id, pane)) return;
          // Declined. From the keyboard that means the keystroke reaches the program in
          // the pane, and there is no keystroke to hand on from here — so the decline is
          // said rather than left as a row that did nothing when it was pressed. Every
          // branch that declines today declines for want of a pane; the second sentence
          // is for an id `ACTION_STATUS` has gone stale on.
          //
          // A `true` is *not* proof that something happened: six branches are handled
          // with nothing to act on, because letting the chord through would send it to
          // the shell instead. Those say so themselves, in `runAction`, so the sentence
          // is the same whichever route pressed them — reading the bool as "done" here
          // was what made six of these rows close the palette in silence.
          s.pushNotice(
            pane === null
              ? t("commandPalette.actsOnTheFocusedPane", { label: binding.label })
              : t("commandPalette.nothingInThisWindowAnswers", { label: binding.label }),
          );
        },
      });
    }

    // The chord each row can also be searched by, in the spelling that can be typed.
    // Applied here rather than written beside each entry so that a row added later is
    // searchable by its key without anyone remembering to say so twice.
    for (const entry of out) {
      const keys = inForce.get(BINDING_BY_ENTRY[entry.id] ?? entry.id);
      if (keys) entry.keys = keys;
    }

    return out;
  }, [s, keymap, onNewPane, branches, commits, saved, variableSets, settingsSets, windows, mutes, keepsSignIns]);

  const grouped = useMemo(() => {
    // Derived here rather than held, so the boost follows the workspace instead of
    // describing the moment the palette opened. Both questions it asks are answered
    // from state already in the store — no read is made to decide how to sort.
    const mine = kind === null ? entries : entries.filter((entry) => entry.category === kind);
    const ranked = rank(mine, words, contextBoost(s)).slice(0, 40);

    // File hits arrive already ranked by the Rust matcher, so they are appended
    // rather than re-scored — re-ranking them here with the simpler local scorer
    // would be strictly worse.
    const fileEntries: Entry[] = files.map((file) => ({
      id: `file.${file.path}`,
      label: file.path,
      category: file.is_dir ? "Folder" : "File",
      mono: true,
      // `path`, not `open`: a File row writes a quoted path at the prompt and opens
      // nothing. A Folder row really does write `cd <path>`, so "cd" is accurate and stays.
      hint: file.is_dir ? "cd" : "path",
      run: () => {
        const text = file.is_dir ? `cd ${shellQuote(file.path)}` : shellQuote(file.path);
        const pane = focusedPaneOf(s);
        // The same two refusals `fill` gives one memo up, written out because `fill` is
        // scoped to `entries` and this list is built in `results`.
        const wrote = pane === null ? null : writeToPane(pane, text);
        if (wrote !== "written") {
          s.pushNotice(
            wrote === null
              ? t("palette.fill.noPane", { text })
              : paneWriteRefusal(wrote, t("palette.fill.noShell", { text })),
          );
          return false;
        }
        s.setSurface("terminal");
        return true;
      },
    }));

    // The best matches again, to open beside the pane in focus. Few, because each is a second row
    // for a file that has one.
    const root = s.environment?.project_root?.replace(/\/+$/, "");
    const besideEntries: Entry[] = files
      .filter((file) => root && !file.is_dir)
      .slice(0, SPLIT_ROWS)
      .map((file) => ({
        id: `split.${file.path}`,
        label: t("palette.openInSplit", { path: file.path }),
        category: "File",
        hint: t("palette.hint.split"),
        run: () => {
          openFileInSplit(file.path.startsWith("/") ? file.path : `${root}/${file.path}`);
          return true;
        },
      }));

    // Whole lines of a file that hold the words. Choosing one opens the file to read and
    // writes nothing to a pane.
    const textEntries: Entry[] = passages.map((passage) => ({
      id: `text.${passage.path}:${passage.start_line}`,
      label: `${passage.path}:${passage.start_line}–${passage.end_line}`,
      category: "Text",
      mono: true,
      hint: passage.text.split("\n").find((line) => line.trim() !== "")?.trim().slice(0, 80) ?? "",
      run: () => {
        // From the project's root: the host resolves a bare relative path against its own
        // working directory, which is not the project.
        const root = s.environment?.project_root;
        s.setMarkdownFile(root ? `${root.replace(/\/+$/, "")}/${passage.path}` : passage.path);
        return true;
      },
    }));

    // Interleave: when the query looks like a path, files lead.
    const looksLikePath = words.includes("/") || words.includes(".");
    const typed = words.trim().length > 0;
    // Untyped, every row is a candidate and the cap is per group, below.
    const matched = looksLikePath
      ? [...fileEntries, ...ranked]
      : [...(typed ? ranked : mine.filter((entry) => kind !== null || !entry.typedOnly)), ...fileEntries];
    matched.push(...besideEntries, ...textEntries);
    // An answer that was on its way when the limit went on is not of the kind asked for.
    if (kind !== null) matched.splice(0, matched.length, ...matched.filter((entry) => entry.category === kind));

    // Into the four groups. Each keeps the order its rows already had, which is the
    // ranking; the groups themselves are in the design's order while nothing is typed and
    // in order of their best match once something is, so row zero is the best match.
    const groups = PALETTE_GROUPS().map(([id, heading]) => ({
      id,
      heading,
      rows: matched.filter((entry) => groupOf(entry) === id),
    })).filter((group) => group.rows.length > 0);
    if (!typed && kind === null) {
      for (const group of groups) {
        if (group.id === "terminal") {
          const first = UNTYPED_TERMINAL_FIRST.flatMap((id) => group.rows.filter((row) => row.id === id));
          group.rows = [...first, ...group.rows.filter((row) => !first.includes(row))].slice(0, UNTYPED_SHORT_GROUP);
        } else if (group.id === "goto") {
          // The places alone, as the design lists them; tabs, layouts and arrangements are
          // found by typing.
          group.rows = group.rows.filter((row) => row.category === "Surface").slice(0, UNTYPED_ROWS_PER_GROUP);
        } else {
          group.rows = group.rows.slice(0, group.id === "show" ? UNTYPED_SHORT_GROUP : UNTYPED_ROWS_PER_GROUP);
        }
      }
      return groups;
    }
    groups.sort((a, b) => matched.indexOf(a.rows[0]!) - matched.indexOf(b.rows[0]!));
    // The cap is on the rows drawn, taken from the best-matching group down.
    let room = 60;
    for (const group of groups) {
      group.rows = group.rows.slice(0, room);
      room -= group.rows.length;
    }
    return groups.filter((group) => group.rows.length > 0);
  }, [entries, words, kind, files, passages, s]);

  // Limited, the list is what was asked for and is drawn as one, words or none.
  const typed = kind !== null || query.trim().length > 0;

  /** The rows in the order they are drawn, which is the order the arrow keys walk. */
  const results = useMemo(() => grouped.flatMap((group) => group.rows), [grouped]);

  useEffect(() => {
    setIndex(0);
  }, [query]);

  function runSelected() {
    const entry = results[index];
    if (!entry) return;
    // A row that needs a word takes the box instead of running. The palette stays open
    // because the answer is typed into the control that is already focused — closing it
    // to raise a dialog would move the keyboard twice for one word.
    if (entry.ask) {
      setAsk(entry.ask);
      setQuery("");
      return;
    }
    // A refusal stays open with its notice, as the empty state's own offer below does.
    if (entry.run() === false) return;
    s.setPalette(false);
  }

  /**
   * Hand the typed word to the row that asked for it.
   *
   * Trimmed, and an empty answer sends nothing: the prompt beside the box says so, so
   * nothing here is a control that silently declines. The palette closes on a real
   * answer, because what happens next is the row's business and it happens in the pane.
   */
  function answerAsk() {
    if (ask === null) return;
    const answer = query.trim();
    if (answer.length === 0) return;
    ask.answered(answer);
    setAsk(null);
    s.setPalette(false);
  }

  /** The pane the empty state offers to fill, and null when there is not one. */
  const focusedPaneId = focusedPaneOf(s);

  /**
   * With nothing matching, put what was typed on the prompt instead.
   *
   * The same act every other row performs, with the query standing in for a label
   * nobody wrote: the text goes across verbatim, no newline follows it, and the surface
   * switches once it has landed, so it can be read there. Unquoted, deliberately — this is
   * a command line the user typed, not a path the palette chose for them, and quoting
   * it would send something other than what the empty state said it would.
   *
   * Silent with no pane, because the empty state does not make the offer then. The
   * check is here as well because the two are read at different moments — the sentence
   * when the list emptied, this when Return was pressed. A refusal is said and the
   * palette stays where it was: switching to a pane the text never reached would show
   * an empty prompt as the place it landed.
   */
  function offerQueryToPane() {
    if (focusedPaneId === null) return;
    const wrote = writeToPane(focusedPaneId, query);
    if (wrote !== "written") {
      s.pushNotice(paneWriteRefusal(wrote, t("palette.fill.noShell", { text: query })));
      return;
    }
    s.setSurface("terminal");
    s.setPalette(false);
  }

  return (
    <CommandDialog
      label={t("palette.label")}
      onClose={() => s.setPalette(false)}
      // Named for the visual harness and the overlay tests, which find the card by it.
      data-testid="palette-dialog"
    >
      {/*
        `esc` in the field's own key cap is drawn rather than looked up in the keymap, and
        it is the one chord in this file that is. Escape here is not the `overlay.close`
        binding a user can move: `App`'s window handler answers a bare Escape in capture
        and closes whatever overlay is open, so what this says is true whatever Settings holds.
      */}
      <CommandInput
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          // While a row is asking for a word there are no rows to walk and nothing to
          // take from the list: Return answers the question, and nothing else here
          // claims a key.
          if (ask !== null) {
            if (e.key === "Enter") {
              e.preventDefault();
              answerAsk();
            }
            // Escape is deliberately absent: `overlay.close` answers it on `window` in
            // capture and consumes it, so a branch here could never run.
            return;
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setIndex((i) => Math.min(i + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setIndex((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            // With no row to take, Return takes what was typed. Plain Return rather
            // than ⌘⏎, which `composer.send` owns: a palette that answered it would
            // be a second meaning for a chord that already has one.
            // Not while limited: what is in the field then begins with the limit's own name.
            if (results.length > 0) runSelected();
            else if (kind === null) offerQueryToPane();
          } else if (e.key === "Escape") {
            s.setPalette(false);
          }
        }}
        placeholder={ask?.placeholder ?? t("palette.placeholder")}
        aria-label={ask === null ? t("commandPalette.commandOrSearch") : ask.placeholder}
        // Focus never leaves this input, so without these the arrow keys move a
        // highlight a screen reader is never told about.
        aria-controls="palette-results"
        aria-activedescendant={results[index] ? `palette-row-${index}` : undefined}
        data-testid="palette-input"
      />

      {ask === null && (
        <ul
          aria-label={t("palette.limit")}
          data-testid="palette-limit"
          className="m-0 flex flex-none list-none items-center gap-1 overflow-x-auto border-b px-3 py-1.5 text-xs [scrollbar-width:none]"
        >
          <li aria-hidden className="flex-none pr-1 text-muted-foreground">{t("palette.limit")}</li>
          {KINDS.filter((each) => each === kind || HOST_KINDS.has(each) || entries.some((entry) => entry.category === each))
            // The one that is on stands first, so it is in view however far the row scrolls.
            .sort((a, b) => Number(b === kind) - Number(a === kind))
            .map((each) => (
              <li key={each} className="flex-none"><Toggle
                size="sm"
                pressed={each === kind}
                className="h-6 px-2 text-xs font-normal"
                onPressedChange={(on) => {
                  setQuery(on ? `${kindWord(each).toLowerCase()}: ${words}` : words);
                  inputRef.current?.focus();
                }}
              >
                {each === kind && <Check aria-hidden className="size-3" />}
                {kindWord(each)}
              </Toggle></li>
            ))}
        </ul>
      )}
      <CommandList>
        {ask !== null ? (
          // The rows are gone while the question is up, so nothing on screen can be
          // taken by a Return meant for the answer. The sentence says what the answer
          // will do, and says what an empty box does rather than leaving a Return that
          // appears to have been ignored.
          <CommandEmpty data-testid="palette-ask">
            {ask.prompt}
            {query.trim().length === 0 ? ` ${t("commandPalette.nothingIsSentWhileThe")}` : ""}
          </CommandEmpty>
        ) : results.length === 0 && kind !== null ? (
          <CommandEmpty data-testid="palette-empty">
            {kind === "Text" && words.trim().length < 3
              ? t("palette.limit.short")
              : t("palette.limit.empty", { kind, words: words.trim() })}
          </CommandEmpty>
        ) : results.length === 0 ? (
          <CommandEmpty data-testid="palette-empty">
            {/*
             * The offer first, because it is what to do next, and only where there is
             * a pane to make it about: an empty state naming a key that would do
             * nothing is the dead end this is here to remove.
             */}
            {focusedPaneId === null
              ? t("commandPalette.nothingMatchesAndThereIs", { query })
              : t("commandPalette.nothingMatchesReturnTypesIt", { query })}{" "}
            {/*
              What was searched, as a list. Every source is named: an empty state that
              leaves one out is one a reader will conclude the palette cannot search.
              The commit bound stays, because a number there is what keeps "commits"
              from reading as all of them.
            */}{t("commandPalette.thePaletteCoversWhatIs", { rECENTCOMMITS: RECENT_COMMITS })}</CommandEmpty>
        ) : (
          // The list the input's `aria-controls` names. A row is pointed at by
          // `aria-activedescendant`, which is why each one has an id of its own, and the
          // id is its place in the drawn order, across the groups.
          <div role="listbox" id="palette-results" aria-label={t("palette.results")}>
            {grouped.map((group) => (
              <CommandGroup key={group.id} heading={group.heading}>
                {group.rows.map((entry) => {
                  const i = results.indexOf(entry);
                  return (
                    // Hover and selection are one state in this control, because
                    // `onMouseEnter` moves the index: a hovered row *is* the row Return
                    // runs, so the two must not be able to look different.
                    <CommandItem
                      key={entry.id}
                      id={`palette-row-${i}`}
                      data-testid="palette-result"
                      className={entry.wraps ? "h-auto min-h-8 py-1.5" : undefined}
                      selected={i === index}
                      onMouseEnter={() => setIndex(i)}
                      onClick={runSelected}
                    >
                      {/* What kind of thing the row is, inside its group: a file, a
                          branch and a commit are all Terminal rows and not the same. A
                          column once something is typed, where results of every kind are
                          mixed; untyped, the menu the design draws, a glyph, with the word
                          kept for a screen reader. */}
                      {typed ? (
                        <span style={{ width: CATEGORY_COLUMN, flex: "none", fontSize: 12 }}>
                          {kindWord(entry.category)}
                        </span>
                      ) : (
                        <>
                          <RowIcon entry={entry} />
                          <span className="sr-only">{kindWord(entry.category)}</span>
                        </>
                      )}
                      {/*
                        The face is the row's, not the list's. See `Entry.mono`: an
                        action's name is prose and a command out of history is not.
                      */}
                      <span
                        style={{
                          flex: 1,
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: entry.wraps ? "normal" : "nowrap",
                          color: "var(--foreground)",
                          fontFamily: entry.mono ? "var(--font-mono)" : undefined,
                        }}
                      >
                        {masked(typed ? entry.label : (entry.menuLabel ?? entry.label))}
                      </span>
                      {/*
                        One right-hand column, filled by whichever of the two the row
                        has, never both and never a fourth span: readers in the test
                        suite walk these spans by index. A reason is drawn in the
                        foreground because it is there to be read before the row is
                        pressed; a hint is muted, because a chord or a count is furniture.
                      */}
                      {entry.reason ? (
                        <span style={{ ...HINT, maxWidth: 240, color: "var(--foreground)" }}>
                          {entry.reason}
                        </span>
                      ) : entry.hint ? (
                        <span style={{ ...HINT, maxWidth: 200 }}>{masked(entry.hint)}</span>
                      ) : i === index ? (
                        // What Return does here, on the row it would do it to.
                        <CornerDownLeft aria-hidden className="size-3.5 flex-none text-muted-foreground" />
                      ) : null}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </div>
        )}
      </CommandList>
    </CommandDialog>
  );
}

/** An untyped row's glyph, or a blank of the same width so the labels line up. */
function RowIcon({ entry }: { entry: Entry }) {
  if (entry.waiting) return <WaitingGlyph state={entry.waiting} />;
  const Icon = entry.icon ?? CATEGORY_ICON[entry.category];
  return Icon ? (
    <Icon aria-hidden className="size-4 flex-none text-muted-foreground" />
  ) : (
    <svg aria-hidden className="size-4 flex-none" />
  );
}

/** The right-hand column of a row: one line, cut with an ellipsis, at the 12px floor. */
const HINT = {
  flex: "none",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontSize: 12,
} as const;

/**
 * The pane every row that acts on one acts on: the focused pane of the active tab.
 *
 * Written once and read from three places — the rows, the empty state's sentence, and
 * what Return does when that sentence is on screen. Two of the three decide whether to
 * make an offer at all, so a second spelling of this would be an offer made under one
 * rule and honoured under another.
 */
function focusedPaneOf(s: ReturnType<typeof useWorkspace.getState>): string | null {
  return s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;
}

/**
 * The categories worth {@link CONTEXT_BOOST} right now, and the whole list of them.
 *
 * Two, each on one condition, both answered from state the store already holds — a
 * palette that had to ask the host something before it could sort would be paying a
 * round trip per keystroke to change an order by half a tier.
 *
 * `dirty` rather than `files.length`, because `git-service` computes it to exclude
 * untracked files and says why: a repository with build output lying around is not one
 * where somebody is working on a branch, and a boost that applied everywhere would mean
 * nothing anywhere.
 *
 * `threadsNeedingUser` is the same derivation the Deck's "Waiting on you" heading and
 * the top bar's chip read, so the palette cannot come to disagree with either about
 * whether an agent is stopped. Not `approvalSheetOpen`, which was the other candidate: a
 * request raised by a Thread already puts that Thread in a waiting state, and a request
 * with no Thread behind it is a command classified in a pane — boosting the agent rows
 * for that one would be a reorder with nothing to do with what asked for it.
 *
 * The Agents category is New Thread and the agent profiles. The Go to Agents row is a
 * Surface and the agent chords are Keyboard, and neither is boosted — the boost is
 * explainable because it names a category, and one that reached across categories to
 * collect "related" rows would be back to guessing.
 */
function contextBoost(s: ReturnType<typeof useWorkspace.getState>): ReadonlySet<string> {
  const boosted = new Set<string>();
  if (s.gitStatus?.dirty) boosted.add("Branch");
  if (threadsNeedingUser(s).length > 0) boosted.add("Agents");
  return boosted;
}

/**
 * Rank entries against a query.
 *
 * Subsequence matching so "mcp" finds "Mission Control Pane", with exact prefix
 * and word-boundary matches promoted. Kept simple and stable on purpose.
 *
 * `boosted` is the categories in context, from {@link contextBoost}, and the arithmetic
 * is what keeps that feature bounded: the tiers are 100 apart, the tiebreak on label
 * length is worth less than a point, and {@link CONTEXT_BOOST} is 50 — so a boosted row
 * outranks an unboosted one it tied with and never outranks one that matched better.
 * `palette.ranking.dom.test.tsx` asserts that across every adjacent pair of tiers rather
 * than trusting the three numbers to stay in that relationship.
 *
 * An empty query is not ranked at all, boost or no boost. The list is then the whole
 * palette in the order it was built, and reordering the first screen of it by what the
 * workspace happens to be doing would move rows under the fingers of somebody who
 * opened the palette and pressed Down twice.
 *
 * Ordering within one score is the order the entries were built in: `Array.sort` is
 * stable in every engine this ships on, and the build order is fixed, so two rows that
 * score alike keep the order the file gives them rather than swapping between renders.
 *
 * A row's chord is matched in both of its spellings. The hint carries the drawn form,
 * `⇧⌘P`, which is what a user reads off the screen and has no way to type back in;
 * `entry.keys` carries `mod+shift+p`, which is what Settings → Keyboard writes and what
 * they can. Searching for a key you can see is the reason the keyboard rows exist.
 *
 * The loose subsequence pass runs over the label and its category only, never the hint.
 * A hint can be a whole sentence — the reason an action has no working chord — and six
 * letters in order can be found in almost any sentence, so a subsequence over one
 * answers a query about layouts with a row about agent modes. A hint is still matched as
 * a substring above, which is how "running", "⌘W" and an alias expansion are found.
 *
 * The completion menu filters its rows with it too (#993).
 */
export function rank<T extends Pick<Entry, "label" | "hint" | "reason" | "keys"> & { category: string }>(
  entries: T[],
  query: string,
  boosted: ReadonlySet<string>,
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;

  const scored: { entry: T; score: number }[] = [];
  for (const entry of entries) {
    // `reason` is in here for `hint`'s reason: it is the row's right-hand column, and a
    // reader who saw a sentence on a row has only its words to come back with. The
    // parenthesis matters — `toLowerCase` on a concatenation and not on its last piece.
    const haystack = (
      `${entry.label} ${kindWord(entry.category)} ${entry.hint ?? ""} ` +
      `${entry.reason ?? ""} ${entry.keys ?? ""}`
    ).toLowerCase();
    const label = entry.label.toLowerCase();

    let score = -1;
    if (label.startsWith(q)) score = 1000;
    else if (label.includes(q)) score = 700;
    else if (haystack.includes(q)) score = 400;
    else if (isSubsequence(q, label)) score = 200;
    else if (isSubsequence(q, `${label} ${kindWord(entry.category).toLowerCase()}`)) score = 100;

    if (score > 0) {
      // Shorter labels win ties: they are usually the more general action.
      // The boost is added after the tier is decided, never as a tier of its own.
      scored.push({
        entry,
        score:
          score -
          Math.min(label.length, 99) / 100 +
          (boosted.has(entry.category) ? CONTEXT_BOOST : 0),
      });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.entry);
}

/**
 * Quote a path for a shell command line.
 *
 * A path with a space typed unquoted becomes two arguments, which is a confusing
 * failure when it happens by way of a completion the user did not type.
 */
function shellQuote(path: string): string {
  return /[^\w./@-]/.test(path) ? `'${path.replace(/'/g, "'\\''")}'` : path;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i++;
    if (i === needle.length) return true;
  }
  return needle.length === 0;
}

/**
 * How many workflows the `.tervin/` listing found.
 *
 * From the listing already in the store rather than a second read of the directory: the
 * palette's hint is a count, and a count worth a round trip on every keystroke is not.
 */
function workflowCount(dir: api.WorkspaceDirectory): number {
  return dir.entries.filter((e) => e.member === "workflow").length;
}

/**
 * How many notebooks the directory listing found.
 *
 * The hint says "reading only" rather than "not enabled" where consent is missing,
 * because a notebook can be read either way — it is a document — and only running a cell
 * of one is gated.
 */
function notebookCount(dir: api.WorkspaceDirectory): number {
  return dir.entries.filter((e) => e.member === "notebook").length;
}

/**
 * What a branch row says beside the name: whether it is the one checked out, and what
 * was last done on it.
 *
 * `is_head` is the repository's own answer rather than a comparison against
 * `gitStatus`, which is the same fact read a second way and disagrees with the first in
 * a detached HEAD. A branch whose last subject is empty gets the mark alone, and a
 * branch with neither gets no hint — an empty string in that column would draw a
 * separator with nothing on either side of it.
 */
function branchHint(branch: api.Branch): string | undefined {
  const subject = branch.last_commit_subject ?? undefined;
  if (!branch.is_head) return subject;
  return subject === undefined ? t("palette.hint.current") : `${t("palette.hint.current")} · ${subject}`;
}

/**
 * What a commit row says beside its subject: the short sha, and who is answerable for
 * the commit.
 *
 * Every row carries one mark or the other, so an unmarked row never means anything.
 * `external` is true for a commit with no Tervin trailer in it — an agent's `git
 * commit` inside a pane, a colleague's, the user's own from another terminal — and
 * naming the author there is what keeps the palette from presenting work Tervin did not
 * make as though it were the user's. A squash Tervin made carries the trailer, and so does
 * any commit somebody typed it into, so the row says what the message names and no more.
 *
 * Exported for universal search, which lists commits too. Two spellings of this would be
 * two answers to "who is answerable for this commit" in two lists a user reads as one
 * product — which is the failure `external` exists to prevent, arrived at by copying.
 */
export function commitHint(commit: api.Commit): string {
  return commit.external
    ? `${commit.short_sha} · ${commit.author_name}`
    : t("commandPalette.namesTervinInItsMessage", { shortSha: commit.short_sha });
}

/**
 * A count and the thing counted, pluralised.
 *
 * "1 cells" in a hint is small and it is the kind of small that makes a reader stop
 * trusting the numbers beside it, which here are counts of command lines somebody is
 * deciding whether to run.
 */
function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * The first sentence of a reason, for the hint column.
 *
 * `ACTION_STATUS` writes a paragraph, because the reference sheet has a whole row to
 * spend on it and the question — what does this chord actually do — deserves the
 * paragraph. The hint column is 220px, so what fits is the opening claim: "Nothing
 * dispatches it." The rest is not thrown away; activating the row says all of it.
 */
function openingSentence(text: string): string {
  const stop = text.indexOf(". ");
  return stop === -1 ? text : text.slice(0, stop + 1);
}
