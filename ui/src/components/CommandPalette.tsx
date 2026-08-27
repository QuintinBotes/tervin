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
 * Return on a prompt is a separate act by a person. `TESTING.md` 4.5 holds that for the
 * three pickers and it is the rule this file follows too — which is why a workflow row
 * opens the workflow panel with its rendered lines on screen rather than starting the
 * sequence, and why a branch row writes `git switch` and checks nothing out. The
 * palette offers; the surface that shows the commands is where they are agreed to.
 *
 * The third of those is not an exception to the second. "New pane", a terminal profile,
 * a saved arrangement and a connection all open a pane, and what a pane does when it
 * opens is start a shell — asking for one is the request, not a command smuggled into a
 * prompt somebody was already using.
 *
 * The empty state is the same rule with no row behind it. When nothing matches, Return
 * puts what was typed on the focused pane's prompt, verbatim and unrun. That is the
 * mockup's shape — an empty state that offers the next action rather than reporting a
 * dead end — reached with the mechanism every other row here uses. The mockup's own
 * words were *"No matches. ⌘⏎ runs it in the focused pane"*, and neither half of that
 * survived: running it is the one thing a picker may not do, and ⌘⏎ already sends a
 * prompt to an agent.
 *
 * ### The zellij rows, which do act
 *
 * Four rows break the heading above, and they are the only ones. A pane Tervin opened
 * onto a zellij session — from Connections, which is where the launch details these rows
 * are read from come from — gets New tab, New pane, Rename tab and Go to tab, and
 * activating one sends a `zellij action` to that session. Nothing is filled and no Return
 * is waited for; nothing is written to the pane either, so this is not a picker that
 * submits. The rule it is an exception to is not "the palette is trusted": it is that a
 * picker's safeguard is *reading the line at your prompt*, and this pane has no prompt
 * to read it at. What is on screen is zellij, and a `zellij action` is an argv on a
 * socket rather than a line anyone could type there. So the consent moves earlier and
 * covers everything that will be sent, exactly as `RemoteIntegration` and `steprunner`
 * argue for themselves — one command, rendered by the host from the argv it will run,
 * shown whole to Tervin Rules, never composed from anything the pane is holding.
 * `store.ts`'s `runZellijVerb` is the whole of that path and it is the only caller of
 * `api.zellijAction`; a denial there means nothing is sent.
 *
 * What that gate amounts to today is stated rather than implied, because the sentence
 * above used to end "and recorded in the audit" and that was not true of these rows: a
 * `zellij action` line classifies Low and the shipped rules name no zellij, so the answer
 * is usually allow, and `evaluate_action` writes an audit row for a trigger's action and
 * not for a person's — so an allowed row leaves no record anywhere. What is recorded is a
 * decision somebody took: `rules_resolve` writes that row when a held request is
 * answered. Held is not hypothetical either, and the way it happens is unobvious — the
 * shipped rules are unanchored patterns read against the whole line, and a *tab name* is
 * part of the line, so renaming a tab to `git push --force` raises the sheet under that
 * rule's own sentence. `runZellijVerb`'s doc carries the argument; the claim these rows
 * make is that the line judged is the line run and that every refusal path sends nothing.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../lib/api";
import { ACTION_STATUS, DEFAULT_BINDINGS, keymapFor } from "../lib/keymap";
import { listPanes } from "../lib/panes";
import {
  defaultPaneFields,
  LAYOUT_MODES,
  tabDisplayTitle,
  threadsNeedingUser,
  useWorkspace,
  zellijSessionOf,
} from "../lib/store";
import { chooseProject, runAction, SURFACES } from "../App";
import { sshDetail } from "./ConnectionsPanel";
import { writeToPane } from "./TerminalPane";

/** A row. Exported with {@link rank}, which cannot be tested without one. */
export interface Entry {
  id: string;
  label: string;
  category: string;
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
   * gets you. Two families use it: a bound action `ACTION_STATUS` records as dispatched
   * by nothing, and {@link SINGLE_WINDOW}, which is a refusal rather than a gap.
   *
   * It occupies the row's right-hand column *instead of* {@link hint}, never beside it,
   * and that is a decision rather than a layout constraint. The column is one thing per
   * row, and for a refused row the honest thing to put in it is the reason: `agent.approve`
   * carries ⇧⌘A, and printing that chord would be an instruction to press a key that
   * approves nothing.
   *
   * Shortened to what the column can hold — {@link openingSentence} — because pressing
   * the row is what puts the whole reason on screen, as a notice. Matched by {@link rank}
   * for the same reason `hint` is: somebody who read a reason off a row and came back
   * looking for it has only those words to search with.
   */
  reason?: string;
  run: () => void;
  /**
   * A word this row cannot be run without, asked for in the palette's own box.
   *
   * Activating such a row does not close the palette: the query box becomes the answer
   * box, {@link Ask.prompt} says what is being asked for, and Return hands the text to
   * {@link Ask.answered}. Escape closes the palette outright — `overlay.close` answers
   * it on `window` in capture, so there is no smaller step for it to take.
   *
   * One row uses it today — renaming a zellij tab, which has nowhere else to take a
   * name from — and it is deliberately a field on the row rather than a surface of its
   * own: a second overlay over an overlay would take the keyboard from the one that
   * already has it.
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
  // `runAction` answers ⇧⌘N with the same case as ⌘T — a pane beside the focused one,
  // in the tab that is already open — so a row reading "New tab" would promise a tab
  // and produce the New pane row above it. The chord's label belongs to `keymap.ts`;
  // what this file may decide is that the palette does not repeat it.
  "tab.new",
]);

/**
 * The one row here that names something Tervin has decided not to build.
 *
 * Every other refused row in this palette is an action that exists and has no
 * dispatcher; this is a request the product answers *no* to. A terminal that puts a pane
 * in a window of its own is what iTerm2, Ghostty and Terminal.app all do, so somebody
 * arriving from one of them types "detach" and — before this row — got the pane-to-tab
 * action and no explanation of the difference. An absent route is drawn with the reason
 * rather than left out, which is `docs/DESIGN.md`'s rule about a route that does not
 * resolve, and the alternative here was the worse half of it: a search that comes back
 * empty reads as "Tervin has not got round to it".
 *
 * The claim is checkable rather than aspirational. `docs/ARCHITECTURE.md` records that
 * this build "has two Tauri plugins and one window", and every pane in the tree belongs
 * to a tab of that window — so there is nowhere for a detached pane to go. The second
 * sentence names what does exist, because a refusal that leaves somebody with nothing to
 * do next is half an answer.
 *
 * `Workspace` rather than a category of its own: nineteen rows about panes, tabs and the
 * window already carry it, and a new category would be a column measurement in
 * `palette.ranking.dom.test.tsx` bought for one row.
 */
export const SINGLE_WINDOW = {
  id: "window.detach.refused",
  label: "Detach this pane to its own window",
  category: "Workspace",
  reason: "Refused — Tervin builds a single window.",
  // The refusal and what exists instead, and nothing after them: "which is the nearest
  // thing that exists" was the notice grading its own answer.
  sentence:
    "Refused: Tervin builds a single window, so there is nowhere for a detached pane " +
    "to go. Detach pane to new tab — ⌥⌘T — moves it into a tab of this one.",
} as const;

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
 * The widest is "Terminal profiles" at 87.5px: the sum of the `hmtx` advances of its
 * characters in `ibm-plex-sans-latin-400-normal.woff2`, the file `design/fonts.css`
 * ships, at `--text-meta`'s 11.5px and ignoring kerning, which makes it an upper bound.
 * 92 is the next 4px step that clears it. `palette.ranking.dom.test.tsx` holds the
 * measurement for every category and fails when one is added without being measured.
 */
export const CATEGORY_COLUMN = 92;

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
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<api.Completion[]>([]);
  const [branches, setBranches] = useState<api.Branch[]>([]);
  const [commits, setCommits] = useState<api.Commit[]>([]);
  const [saved, setSaved] = useState<api.SavedConnection[]>([]);
  const [zellijTabs, setZellijTabs] = useState<string[]>([]);
  /** The row that is waiting for a word, or null while the rows are on screen. */
  const [ask, setAsk] = useState<Ask | null>(null);

  /**
   * The zellij session the focused pane is attached to, or null.
   *
   * The pane's own evidence, through the store's one answer to the question — see
   * `zellijSessionOf`. It decides both whether the rows below exist and which session
   * they act on, so there is nothing here that could offer a row for one session and
   * act on another.
   */
  const zellijSession = zellijSessionOf(s.panes[focusedPaneOf(s) ?? ""]);

  // The session's tabs, so "Go to tab" can name them.
  //
  // A read, and it is the only zellij call this palette makes without asking Tervin
  // Rules first: `query-tab-names` starts nothing and changes nothing, exactly as
  // `list-sessions` does not, and what a person consents to is going to a tab rather
  // than learning that it is there. Once per opening, like the git reads above and for
  // the same reason — this component is mounted only while the palette is open and the
  // focused pane cannot change under it, so the alternative is a round trip to the
  // zellij server per character typed.
  //
  // A failure leaves no go-to rows and says nothing, which is this file's rule for a
  // read that fails: there is one line per row and no room for a reason, and the two
  // verbs that need no tab list are still offered.
  useEffect(() => {
    if (zellijSession === null) {
      setZellijTabs([]);
      return;
    }
    let cancelled = false;
    void api
      .zellijQueryTabs(zellijSession)
      .then((names) => {
        if (!cancelled) setZellijTabs(names);
      })
      .catch(() => {
        if (!cancelled) setZellijTabs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [zellijSession]);

  // Project files, ranked by the same matcher the composer uses.
  //
  // Fetched rather than filtered locally: the index can hold 200k paths, and
  // shipping that to the frontend to filter would cost far more than a query.
  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(() => {
      void api
        .pathComplete(query, "any", null, 30)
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
  }, [query]);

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
  const keymap = keymapFor(s.keybindings, s.customKeybindings);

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
     * Put a command line on the focused pane's prompt, unrun.
     *
     * `TESTING.md` 4.5 for the text — no newline is written here, ever — and the tab
     * rows' surface switch for where it lands: a line typed into a pane on a surface
     * nobody is looking at cannot be read before Return is pressed, and reading it
     * first is the whole of what "fills and does not run" is worth.
     *
     * With no pane there is nothing to fill, and that is said rather than left as a row
     * that did nothing when it was pressed — the same answer the keyboard rows below
     * give for the same absence. A pane whose supervisor this window has lost is the
     * same failure one case further on and is said the same way.
     */
    const fill = (command: string) => {
      const pane = focusedPane();
      // Both refusals, not only the first. A pane whose supervisor this window has lost
      // takes no bytes and says so by returning false, and a fill that reported nothing
      // there is the row that did nothing when it was pressed, one case further on.
      if (pane === null || !writeToPane(pane, command)) {
        s.pushNotice(
          pane === null
            ? `There is no focused pane to put “${command}” in.`
            : `The focused pane has no shell this window can reach, so “${command}” was not sent.`,
        );
        return;
      }
      // After the write, so the surface only changes on a write that landed.
      s.setSurface("terminal");
    };

    out.push({
      id: "pane.new",
      label: "New pane",
      category: "Workspace",
      hint: chord("pane.new"),
      run: onNewPane,
    });
    // The same pane `⌘D` produces, down to the default terminal profile: a split from
    // the palette and a split from the keyboard opening different terminals would be
    // one feature with two answers.
    const freshPane = () => {
      const profile = defaultPaneFields(s);
      return {
        id: crypto.randomUUID(),
        title: "Shell",
        ...profile,
        cwd: profile.cwd ?? s.environment?.project_root ?? ".",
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
      label: "New Thread",
      category: "Agents",
      hint: chord("thread.new"),
      run: () => {
        s.startNewThread();
        s.setSurface("agents");
      },
    });
    // One entry per named terminal, so opening a profile is a search rather than a
    // trip through Settings. Nothing is added when the user has none.
    for (const profile of s.terminalProfiles?.profiles ?? []) {
      out.push({
        id: `terminal.profile.${profile.id}`,
        label: `New pane · ${profile.name}`,
        category: "Terminal profiles",
        hint:
          s.terminalProfiles?.default_profile === profile.id
            ? "default for new panes"
            : undefined,
        run: () => void s.launchTerminalProfile(profile.id),
      });
    }
    out.push({
      id: "commands.history",
      label: "Command history",
      category: "Workspace",
      hint: chord("commands.history"),
      run: () => s.setCommandHistory(true),
    });
    out.push({
      id: "commands.saved",
      label: "Saved commands",
      category: "Workspace",
      hint: chord("commands.saved"),
      run: () => s.setSavedCommands(true),
    });
    // The route to the committed `.tervin/`. It is here and not on a chord or a button
    // because opening a project deliberately does not put this in front of anyone: the
    // notice rail says the directory exists, and this is what that sentence points at.
    // Named with the directory so searching for either word finds it.
    out.push({
      id: "project.directory",
      // No clause after the name explaining what the directory holds: the panel this
      // opens draws that in full, and a row is a name and a route.
      label: "Project directory: .tervin/",
      category: "Workspace",
      // No hint until the directory has actually been read. A row that said "found ·
      // not enabled" before anything was looked at would be reporting a state from
      // the fact that a store field is null.
      hint: !s.workspaceDir
        ? undefined
        : !s.workspaceDir.present
          ? "this project has none"
          : s.workspaceDir.consent.state === "given"
            ? "enabled"
            : "found · not enabled",
      run: () => s.setWorkspaceDirOpen(true),
    });
    // The route to running a committed workflow, and the only one: a workflow is never
    // offered by a pane or started by opening a project. The hint counts what the
    // directory listing found rather than reading the files a second time, and stays
    // blank until it has been read, for the reason the row above gives.
    out.push({
      id: "workflows.open",
      // "run a committed sequence" was also the wrong verb for this row: it opens the
      // panel, which is where the lines are read and consented to. Nothing here runs.
      label: "Workflows: committed sequences of commands",
      category: "Workspace",
      hint: !s.workspaceDir
        ? undefined
        : workflowCount(s.workspaceDir) === 0
          ? "this project has none"
          : `${workflowCount(s.workspaceDir)} in .tervin/` +
            (s.workspaceDir.consent.state === "given" ? "" : " · not enabled"),
      run: () => s.setWorkflowsOpen(true),
    });
    // Notebooks, beside the workflows they share a directory with. A notebook is prose
    // with commands in it, so the label says both: someone looking for "the document
    // about the database" and someone looking for a command should find the same row.
    out.push({
      id: "notebooks.open",
      label: "Notebooks: committed prose and commands",
      category: "Workspace",
      hint: !s.workspaceDir
        ? undefined
        : notebookCount(s.workspaceDir) === 0
          ? "this project has none"
          : `${notebookCount(s.workspaceDir)} in .tervin/` +
            (s.workspaceDir.consent.state === "given" ? "" : " · reading only"),
      run: () => s.setNotebooksOpen(true),
    });
    // Labelled for what the list actually holds. "Paste history" alone would read as the
    // system pasteboard's, which is a list Tervin cannot see and does not keep.
    out.push({
      id: "paste.history",
      label: "Paste history: copied and pasted in Tervin",
      category: "Workspace",
      hint: chord("paste.history"),
      run: () => s.setPasteHistory(true),
    });
    out.push({
      id: "directory.jump",
      label: "Jump to a directory",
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
      label: "Open a different project",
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
      hint: "until the focused pane moves it",
      run: () => void chooseProject(s),
    });
    // Also the last two entries of the top bar's overflow menu, which was removed
    // when Settings was promoted to a button beside it. `search.open` acts on a pane,
    // so the surface is switched first — asking to find something in the terminal
    // from the Review surface otherwise opens a search over a terminal nobody can see.
    out.push({
      id: "search.terminal",
      label: "Find in terminal",
      category: "Workspace",
      hint: chord("search.open"),
      run: () => {
        s.setSurface("terminal");
        s.setSearch(true);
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
      label: "Split right",
      category: "Workspace",
      hint: chord("pane.split.right"),
      run: () => s.splitFocusedPane("row", freshPane()),
    });
    out.push({
      id: "split.v",
      label: "Split down",
      category: "Workspace",
      hint: chord("pane.split.down"),
      run: () => s.splitFocusedPane("column", freshPane()),
    });
    out.push({
      id: "pane.zoom",
      label: "Zoom pane",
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
      label: s.broadcast
        ? "Stop broadcasting input"
        : "Broadcast input to every pane in this tab",
      category: "Workspace",
      hint: chord("input.broadcast"),
      run: () => {
        if (!s.broadcast) s.setSurface("terminal");
        s.toggleBroadcast();
      },
    });
    // Labelled for what it does next, like Broadcast above it, and it runs the store's
    // rule rather than flipping the flag here — so the surface where the inspector
    // cannot act says so from this row exactly as it does from the chord.
    out.push({
      id: "inspector.toggle",
      label: s.inspectorOpen ? "Hide the context inspector" : "Show the context inspector",
      category: "Workspace",
      hint: chord("inspector.toggle"),
      run: () => s.toggleInspector(),
    });
    out.push({
      id: "pane.swap",
      label: "Swap pane with next",
      category: "Workspace",
      hint: chord("pane.swap"),
      run: () => s.swapFocusedPane(),
    });
    out.push({
      id: "pane.detach",
      label: "Detach pane to new tab",
      category: "Workspace",
      hint: chord("pane.detach"),
      run: () => {
        // The focused pane of the active tab, which is the pane every other entry here
        // acts on. `detachPane` answers for itself when there is nothing to move.
        const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId;
        if (paneId) s.detachPane(paneId);
      },
    });
    // Surfaces, so every one is reachable from the keyboard. `SURFACES` is the
    // switcher's own list rather than a second copy of it: the copy that stood here had
    // four members to the switcher's five, and the missing one was History — bound to
    // ⌘5, listed in the nav, dispatched by `runAction`, and unfindable in the one
    // surface whose whole job is to find things.
    for (const surface of SURFACES) {
      out.push({
        id: `surface.${surface.id}`,
        label: `Go to ${surface.label}`,
        category: "Surface",
        run: () => s.setSurface(surface.id),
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
    for (const tab of s.tabs) {
      if (tab.id === s.activeTabId) continue;
      out.push({
        // Not `tab.${tab.id}`: an entry id is also how the keyboard rows below decide
        // which bindings are already offered, and `tab.close` is one of them.
        id: `tab.switch.${tab.id}`,
        label: tabDisplayTitle(tab, s.panes),
        category: "Tab",
        // What is in it, which is the only thing that tells two tabs of the same name
        // apart from here. A tab between being created and getting its first pane holds
        // none, and says so rather than being left without a hint.
        hint: plural(tab.root ? listPanes(tab.root).length : 0, "pane"),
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
    const activeTab = s.tabs.find((t) => t.id === s.activeTabId);
    if (activeTab) {
      out.push({
        id: "tab.rename",
        label: "Rename tab",
        category: "Tab",
        // What it is called now, so the row says which tab it lands on without a second
        // sentence — the strip may be off screen behind another surface.
        hint: tabDisplayTitle(activeTab, s.panes),
        // Empty for the reason the zellij row's is: a row carrying an `ask` is answered
        // rather than run, and there is nothing this could do without the name.
        run: () => {},
        ask: {
          // The last sentence is the way out of a pin, and it names the *other* route on
          // purpose: `answerAsk` refuses an empty answer, so this box cannot be the
          // undo — and a prompt that offered one here would be describing a keystroke
          // that does nothing. A control with no undo is one people stop using, so the
          // undo has to be written down; it just has to be written down truthfully.
          prompt:
            "This tab takes the name and keeps it, whatever the program in it calls " +
            "itself. Return renames it; Escape closes without renaming. To give the " +
            "name back to the pane, rename the tab in the strip and leave the field " +
            "empty — this box sends nothing while it is empty.",
          placeholder: "New name for this tab",
          answered: (name) => {
            s.setSurface("terminal");
            s.renameTab(activeTab.id, name);
          },
        },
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
          label: "Rename pane",
          category: "Tab",
          // What it is called now, which is the ordinal until somebody has named it.
          hint: s.panes[paneId]?.name ?? "in the well's header",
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
    for (const config of s.layouts?.configurations ?? []) {
      out.push({
        id: `arrangement.${config.id}`,
        label: config.name,
        category: "Arrangement",
        // The count alone. The panel says "3 panes in 2 tabs", and that sentence is the
        // panel's — a second copy of it here is a second thing to keep true.
        hint: plural(config.panes.length, "pane"),
        run: () => s.openLayout(config),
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
      label: "Keyboard reference",
      category: "Help",
      hint: chord("keybindings.reference"),
      run: () => s.setReference(true),
    });
    out.push({
      id: "settings",
      label: "Open settings",
      category: "Workspace",
      // One of the four ids the keymap spells differently; `BINDING_BY_ENTRY` is where
      // the gap is recorded, and this lookup is what it is recorded for.
      hint: chord("settings.open"),
      run: () => s.setSettings(true),
    });
    // First run, which spec 21.7 asks be reachable from here as well as from Settings.
    // Unbound on purpose — a chord for a dialog somebody sees once is a chord taken
    // from something they use daily — so the hint says what it does rather than naming
    // a key. Nothing is read or written by opening it; see `beginOnboarding`.
    out.push({
      id: "onboarding",
      label: "Run first-run setup",
      category: "Workspace",
      hint: "four rows, nothing written until you apply",
      run: () => s.beginOnboarding(),
    });
    // The refusal, drawn as a row for the reason at {@link SINGLE_WINDOW}. Pressing it
    // answers in full, exactly as the keyboard rows with no dispatcher do — the column
    // holds one clause and the notice holds the rest, including what to do instead.
    out.push({
      id: SINGLE_WINDOW.id,
      label: SINGLE_WINDOW.label,
      category: SINGLE_WINDOW.category,
      reason: SINGLE_WINDOW.reason,
      run: () => s.pushNotice(SINGLE_WINDOW.sentence),
    });

    // Agent profiles: this is the fast path for switching account or install.
    for (const profile of s.agents?.profiles ?? []) {
      out.push({
        id: `agent.${profile.id}`,
        label: `Agent: ${profile.name}`,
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
    // **Activating one opens it. Nothing here runs.** That is the picker rule — every
    // other row in every picker fills the pane and waits for a person to press Return —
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
            plural(entry.commands.length, "command line") + (enabled ? "" : " · not enabled"),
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
              ? "no runnable cells"
              : plural(entry.commands.length, "cell")) + (enabled ? "" : " · reading only"),
          run: () => s.setNotebooksOpen(true, entry.path),
        });
      }
    }

    // Recent Blocks, so a command can be found and re-run without leaving the
    // keyboard.
    for (const block of s.blocks.slice(0, 60)) {
      if (!block.command) continue;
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
    // The row **writes `git switch` and does not run it**, so nothing here checks
    // anything out. That is the picker rule, and it is what makes a branch row safe to
    // sit two characters of fuzzy match from an empty query: switching branches under
    // uncommitted work is git's business to refuse or allow, and the person pressing
    // Return is the one who decides to ask.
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

    // The actions zellij's own CLI can carry to the session in the focused pane, and
    // only while that pane is one Tervin opened onto a session — the session name comes
    // off the pane's own launch details, so an attach somebody typed at a prompt has
    // none of these rows and the capability note says so. Absent everywhere else: a row
    // that named a session nobody is looking at would be an action aimed by whichever
    // pane happened to be focused when the palette opened.
    //
    // **These rows act. They are the exception to the rule two paragraphs of this
    // file's header state, and the exception needs its own argument.** A picker's
    // safeguard is that the line lands at your prompt, where you read it before pressing
    // Return — and there is no prompt to land on here. The pane is showing a zellij
    // session, not a shell: text written to it goes to whatever zellij has in the
    // focused pane, and a `zellij action` is an argv on a socket rather than a line
    // anybody could type there. So the consent moves earlier and covers the whole of
    // what is sent, which is the argument `RemoteIntegration` and `steprunner` make for
    // themselves. What makes it hold here is that the thing sent is *one command*,
    // rendered by the host from the argv it will run, shown whole to Tervin Rules, and
    // never composed from anything the pane is holding — no scrollback, no screen,
    // nothing typed. A denial is a denial: `runZellijVerb` is the only path to
    // `zellij_action`, and it does not call it unless the gate allows. What the gate is
    // worth on the shipped rule set is in this file's header, and it is less than this
    // paragraph on its own suggests.
    if (zellijSession !== null) {
      const paneId = focusedPane();
      // The directory Tervin Rules is asked about: the focused pane's, which is the
      // pane the session is being acted on from. Null rather than the project root when
      // there is no pane, because a rule scoped to a directory should not match on one
      // this action was never in.
      const cwd = paneId === null ? null : (s.panes[paneId]?.cwd ?? null);
      const verb = (v: api.ZellijVerb) => void s.runZellijVerb(zellijSession, v, cwd);
      // The session on every row, because "New tab" on its own does not say where.
      const hint = `session ${zellijSession}`;
      out.push({
        id: "zellij.new-tab",
        label: "zellij: New tab",
        category: "Connection",
        hint,
        run: () => verb({ kind: "new_tab", name: null }),
      });
      out.push({
        id: "zellij.new-pane",
        label: "zellij: New pane",
        category: "Connection",
        hint,
        run: () => verb({ kind: "new_pane" }),
      });
      out.push({
        id: "zellij.rename-tab",
        label: "zellij: Rename tab",
        category: "Connection",
        hint,
        // The one row in the palette that needs a word before it can run. zellij renames
        // the *focused* tab — its CLI offers no rename-by-target — so the name is the
        // only thing left to ask for, and the sentence below says which tab it lands on.
        //
        // Empty on purpose, and `runSelected` never calls it: a row carrying an `ask`
        // is answered rather than run, and this row has nothing it could do without the
        // name. The field is required so that every row a reader finds here has one
        // place its work is written.
        run: () => {},
        ask: {
          // The second sentence is there because the name is not only a name: it is
          // rendered into the command line Tervin Rules reads, patterns are matched
          // against the whole of that line, and a name carrying something like
          // `git push --force` is held under a rule about pushing. Better said here than
          // met on a sheet whose stated reason is about a remote.
          prompt:
            `The focused tab in zellij session ${zellijSession} takes this name. Return ` +
            `asks Tervin Rules and renames it if the answer is yes; Escape closes ` +
            `without renaming. ` +
            `The name becomes part of the line Tervin Rules reads, so one that reads ` +
            `like a risky command is held for approval.`,
          placeholder: "New name for the focused tab",
          answered: (name) => verb({ kind: "rename_tab", name }),
        },
      });
      for (const tab of zellijTabs) {
        out.push({
          id: `zellij.go-to.${tab}`,
          label: `zellij: Go to tab ${tab}`,
          category: "Connection",
          hint,
          run: () => verb({ kind: "go_to_tab_name", name: tab }),
        });
      }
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
              ? `“${binding.label}” acts on the focused pane, and there is none.`
              : `Nothing in this window answers “${binding.label}”.`,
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
  }, [s, keymap, onNewPane, branches, commits, saved, zellijSession, zellijTabs]);

  const results = useMemo(() => {
    // Derived here rather than held, so the boost follows the workspace instead of
    // describing the moment the palette opened. Both questions it asks are answered
    // from state already in the store — no read is made to decide how to sort.
    const ranked = rank(entries, query, contextBoost(s)).slice(0, 40);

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
        if (pane === null || !writeToPane(pane, text)) {
          s.pushNotice(
            pane === null
              ? `There is no focused pane to put “${text}” in.`
              : `The focused pane has no shell this window can reach, so “${text}” was not sent.`,
          );
          return;
        }
        s.setSurface("terminal");
      },
    }));

    // Interleave: when the query looks like a path, files lead.
    const looksLikePath = query.includes("/") || query.includes(".");
    return looksLikePath
      ? [...fileEntries, ...ranked].slice(0, 60)
      : [...ranked, ...fileEntries].slice(0, 60);
  }, [entries, query, files, s]);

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
    entry.run();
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
   * switches first so it can be read where it landed. Unquoted, deliberately — this is
   * a command line the user typed, not a path the palette chose for them, and quoting
   * it would send something other than what the empty state said it would.
   *
   * Silent with no pane, because the empty state does not make the offer then. The
   * check is here as well because the two are read at different moments — the sentence
   * when the list emptied, this when Return was pressed.
   */
  function offerQueryToPane() {
    if (focusedPaneId === null) return;
    s.setSurface("terminal");
    writeToPane(focusedPaneId, query);
    s.setPalette(false);
  }

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      // The scrim rather than the input, because what reads this is the visual harness
      // and what it wants is the *card*: `tests/e2e/appearance.e2e.ts` finds a dialog's
      // card by taking the one element its scrim wraps, which is how
      // `components/overlays.dom.test.tsx` finds it too. Settings and the keyboard
      // reference already named their scrims; this one had a testid on its query box and
      // none on the dialog, so the palette was the one overlay of the three that could
      // only be pointed at by class.
      data-testid="palette-dialog"
      onClick={() => s.setPalette(false)}
      style={{
        display: "flex",
        justifyContent: "center",
        alignItems: "flex-start",
        paddingTop: "12vh",
        zIndex: 200,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface col"
        // 680 where the redesign draws 660, and the twenty pixels are the difference
        // between this palette and the reference build's. A row here is four columns —
        // a 92px category, the label, a reason of up to 290, and a chord — where the
        // reference draws a 64px group and one word, and 660 leaves the label under
        // 260px on the rows that carry a reason. The category column's width is a
        // measurement rather than a preference; see `CATEGORY_COLUMN`.
        style={{ width: "min(680px, 92vw)", maxHeight: "70vh" }}
      >
        {/*
          The overlay header the redesign gives all nine of them: a mono glyph in the
          accent, the box, and the key that closes it, on one hairline-bottomed row.

          The glyph is `❯` — a prompt, because what this box takes is what you would
          otherwise have typed at one — and `aria-hidden`, because read aloud it is the
          name of a punctuation character rather than a fact about the palette. The
          border moves from the input to this row for the same reason: the rule belongs
          under the whole header, not under the box, and an input carrying its own
          bottom border left the glyph and the chord sitting outside the line.

          `esc` is drawn rather than looked up in the keymap, and it is the one chord in
          this file that is. Escape here is not the `overlay.close` binding a user can
          move: `App`'s window handler answers a bare Escape in capture and closes
          whatever overlay is open, so what this says is true whatever Settings holds.
        */}
        <div
          className="row"
          style={{
            flex: "none",
            gap: "var(--sp-4)",
            padding: "0 var(--sp-4)",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          <span
            aria-hidden="true"
            className="mono"
            style={{ flex: "none", color: "var(--tervin-accent)", fontSize: "var(--text-body)" }}
          >
            ❯
          </span>
        <input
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
              // capture and consumes it, so a branch here could never run. PasteHistory
              // and UnicodePicker carry the same note for the same reason.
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
              // than ⌘⏎, which `composer.send` owns — a palette that answered it would
              // be a second meaning for a chord that already has one.
              if (results.length === 0) offerQueryToPane();
              else runSelected();
            } else if (e.key === "Escape") {
              s.setPalette(false);
            }
          }}
          placeholder={ask?.placeholder ?? "Actions, layouts, agents, workflows, history, aliases…"}
          aria-label={ask === null ? "Search commands" : ask.placeholder}
          // Focus never leaves this input, so without these the arrow keys move a
          // highlight a screen reader is never told about: `aria-selected` is not a valid
          // property of `role="button"` and is dropped. `CompletionMenu.tsx` already does
          // this correctly and is the shape being copied.
          aria-controls="palette-results"
          aria-activedescendant={results[index] ? `palette-row-${index}` : undefined}
          data-testid="palette-input"
          className="grow"
          style={{
            border: "none",
            borderRadius: 0,
            padding: "var(--sp-4) 0",
            minWidth: 0,
            // The surface title's size and not the `.title` role, which also carries 600:
            // this line holds what the user is typing, and a query set in semibold is
            // the interface claiming somebody else's text as its own heading.
            fontSize: "var(--text-title)",
            background: "transparent",
          }}
        />
          <span
            className="mono"
            style={{
              flex: "none",
              color: "var(--tervin-dim)",
              fontSize: "var(--text-chip)",
            }}
          >
            esc
          </span>
        </div>

        {/*
          `--sp-2` around the list, which is the 7px the reference insets it by. It is the
          selection that needs it: `.palette-row`'s fill is the whole row, so with the list
          flush to the card the highlight ran into both edges and read as a band across the
          overlay rather than as one row picked out of a list. The corner that finishes the
          job is `.palette-row`'s and belongs in `base.css` beside the rest of that rule.
        */}
        <div style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-2)" }}>
          {ask !== null ? (
            // The rows are gone while the question is up, so nothing on screen can be
            // taken by a Return meant for the answer. The sentence says what the answer
            // will do, and says what an empty box does rather than leaving a Return that
            // appears to have been ignored.
            <div className="empty" data-testid="palette-ask">
              {ask.prompt}
              {query.trim().length === 0 ? " Nothing is sent while the box is empty." : ""}
            </div>
          ) : results.length === 0 ? (
            <div className="empty" data-testid="palette-empty">
              {/*
               * The offer first, because it is what to do next, and only where there is
               * a pane to make it about — an empty state naming a key that would do
               * nothing is the dead end this is here to remove. "Return" as a word
               * rather than a key cap: this is a sentence, not a hint chip, and the
               * interface already spells this key two ways without adding a third site.
               */}
              {focusedPaneId === null
                ? `Nothing matches “${query}”, and there is no focused pane to put it in.`
                : `Nothing matches “${query}”. Return puts it in the focused pane and does not run it.`}{" "}
              {/*
                What was searched, as a list rather than as a tour of it. Every source is
                still named — an empty state that leaves one out is one a reader will
                conclude the palette cannot search — and what went is the words around
                the names: "the other tabs", "saved arrangements", "your shell aliases",
                "the hosts in your SSH config" and "the connections you saved" each spent
                two or three words on a source the reader is being told is searched in
                the same breath.

                The commit bound is not one of those and stays. A number there is what
                keeps "commits" from reading as all of them, which is a claim this list
                would otherwise be making by leaving it out. The help sentence keeps its
                first clause for the same reason — "there is nothing to search" is a
                capability rather than a description — while where a project's own
                instructions live is a second answer to a question nobody asked here.
              */}
              The palette covers actions and the chords they are bound to, surfaces,
              layouts, arrangements, tabs, background tasks, agent profiles, this
              project's workflows and notebooks, command history, aliases, branches, the
              last {RECENT_COMMITS} commits, SSH hosts, saved connections and every file
              in the project. There are no help articles: the keyboard reference is the
              only document Tervin ships.
            </div>
          ) : (
            // The list the input's `aria-controls` names, and the only element between
            // the two that carries an id: a row is pointed at by
            // `aria-activedescendant`, which is why each one has an id of its own.
            <div role="listbox" id="palette-results" aria-label="Results">
              {results.map((entry, i) => (
                // `.palette-row`, which is spec 20.9's fourth row geometry and not
                // `.list-row` with overrides: 8/14 padding, no hairline under it, no 2px
                // accent border, and its selection is the fill alone. The reasoning is at
                // the rule in `base.css`; the part that belongs here is that hover and
                // selection are one state in this control, because `onMouseEnter` moves
                // the index — a hovered row *is* the row Return runs, so it must not be
                // possible for the two to look different.
                <button
                  key={entry.id}
                  id={`palette-row-${i}`}
                  data-testid="palette-result"
                  // `option`, because `aria-selected` on a `button` is dropped: the
                  // highlight the arrow keys move was drawn and announced to nobody.
                  role="option"
                  aria-selected={i === index}
                  onMouseEnter={() => setIndex(i)}
                  onClick={runSelected}
                  className="palette-row"
                >
                  <span className="meta" style={{ width: CATEGORY_COLUMN, flex: "none" }}>
                    {entry.category}
                  </span>
                  {/*
                    The face is the row's, not the list's. See `Entry.mono`: an action's
                    name is prose and a command out of history is not, and drawing both in
                    monospace made every row look like something that would be sent to a
                    shell. `UniversalSearch` writes this same line for the same reason.
                  */}
                  <span className={entry.mono ? "truncate grow mono" : "truncate grow"}>
                    {entry.label}
                  </span>
                  {/*
                    One right-hand column, filled by whichever of the two the row has.
                    A reason is drawn in the accent, which is this design's one meaning
                    for that colour — *this needs you* — and here what it needs is to be
                    read before the row is pressed. A hint is meta, because a chord or a
                    count is furniture.

                    Never both, and never a fourth span: `reason` and `hint` are set
                    exclusively at every call site, so a row is two or three spans wide
                    exactly as it was. Three readers in the test suite walk these spans by
                    index and one of them is not this surface's to edit.
                  */}
                  {entry.reason ? (
                    <span
                      className="truncate"
                      style={{
                        maxWidth: 290,
                        flex: "none",
                        color: "var(--tervin-accent)",
                        fontSize: "var(--text-meta)",
                      }}
                    >
                      {entry.reason}
                    </span>
                  ) : entry.hint ? (
                    <span className="meta truncate" style={{ maxWidth: 220 }}>
                      {entry.hint}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The pane every row that acts on one acts on: the focused pane of the active tab.
 *
 * Written once and read from three places — the rows, the empty state's sentence, and
 * what Return does when that sentence is on screen. Two of the three decide whether to
 * make an offer at all, so a second spelling of this would be an offer made under one
 * rule and honoured under another.
 */
function focusedPaneOf(s: ReturnType<typeof useWorkspace.getState>): string | null {
  return s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId ?? null;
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
 */
export function rank(
  entries: Entry[],
  query: string,
  boosted: ReadonlySet<string>,
): Entry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;

  const scored: { entry: Entry; score: number }[] = [];
  for (const entry of entries) {
    // `reason` is in here for `hint`'s reason: it is the row's right-hand column, and a
    // reader who saw a sentence on a row has only its words to come back with. The
    // parenthesis matters — `toLowerCase` on a concatenation and not on its last piece.
    const haystack = (
      `${entry.label} ${entry.category} ${entry.hint ?? ""} ` +
      `${entry.reason ?? ""} ${entry.keys ?? ""}`
    ).toLowerCase();
    const label = entry.label.toLowerCase();

    let score = -1;
    if (label.startsWith(q)) score = 1000;
    else if (label.includes(q)) score = 700;
    else if (haystack.includes(q)) score = 400;
    else if (isSubsequence(q, label)) score = 200;
    else if (isSubsequence(q, `${label} ${entry.category.toLowerCase()}`)) score = 100;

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
  return subject === undefined ? "current" : `current · ${subject}`;
}

/**
 * What a commit row says beside its subject: the short sha, and who is answerable for
 * the commit.
 *
 * Every row carries one mark or the other, so an unmarked row never means anything.
 * `external` is true for a commit with no Tervin trailer in it — an agent's `git
 * commit` inside a pane, a colleague's, the user's own from another terminal — and
 * naming the author there is what keeps the palette from presenting work Tervin did not
 * make as though it were the user's. A commit Tervin *did* make says so instead of
 * naming an author, because the trailer is the only thing this row actually knows.
 *
 * Exported for universal search, which lists commits too. Two spellings of this would be
 * two answers to "who is answerable for this commit" in two lists a user reads as one
 * product — which is the failure `external` exists to prevent, arrived at by copying.
 */
export function commitHint(commit: api.Commit): string {
  return commit.external
    ? `${commit.short_sha} · ${commit.author_name}`
    : `${commit.short_sha} · committed through Tervin`;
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
