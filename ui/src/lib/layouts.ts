/**
 * Launch configurations: a named pane arrangement you can open on purpose.
 *
 * A saved session answers "what was I doing when I quit". A launch configuration
 * answers "set me up to work on this" — the same three panes, in the same shape, in
 * the same directories, with the same terminal profiles, every time. Warp calls them
 * launch configurations; iTerm2 calls them window arrangements; the structure is the
 * same one either way.
 *
 * ## Why this is `session.ts` plus two fields and not a second model
 *
 * `SavedTab` and `SavedPane` already describe a pane arrangement with a program,
 * arguments, an environment and a directory per pane. `buildSnapshot` already prunes
 * the tree to the panes it kept, so a layout can never name a pane it does not carry.
 * `planRestore` already remaps every id through a factory, because processes cannot be
 * revived and a launch has none to revive in the first place. Writing a parallel model
 * would mean a second parser for the same bytes, and a second parser is a second chance
 * to disagree about what a pane is.
 *
 * So a launch configuration *is* a `SessionSnapshot`, with an id, a name, and an
 * optional command per pane. `SESSION_VERSION` governs both for the same reason: a
 * change that would misread one file would misread the other.
 *
 * ## The command is typed, never sent
 *
 * A stored command line is shown before it runs — in the row that offers the layout,
 * and then in an offer the pane raises at its first prompt, which types it at the prompt
 * only when the person chooses to (#317: no prompt mark proves the shell wrote it).
 * Nothing here submits it.
 * That is not caution about `rm -rf`; it is that the command was written at save time
 * and read at launch time, and spec 06 turns the same document into a file that arrives
 * with a cloned repository. The model has to carry the intent now so the consent has
 * something to attach to later.
 *
 * Everything in this file is a plain function over plain values, for the reason
 * `session.ts` gives about itself: the awkward cases — a layout naming a profile that
 * has been deleted, a tree whose panes are half missing — are tested directly rather
 * than by driving a renderer.
 */

import type { DirectoryAnswer } from "./api";
import {
  buildSnapshot,
  parseSnapshot,
  planRestore,
  SESSION_VERSION,
  windowOf,
  type RestorePlan,
  type SavedPane,
  type SessionSnapshot,
  type SnapshotSource,
} from "./session";
import { templateFields, type TemplateFields } from "./templates";

/**
 * The prefix every launch configuration's workspace id carries.
 *
 * Launch configurations live in the same `workspaces` table as the saved session, so
 * the two must be separable by inspection alone — a listing has only ids and names to
 * go on. The prefix is what reserves `session.ts`'s `SESSION_ID` rather than a list of
 * names to exclude, which would need updating every time another kind of row is stored
 * here.
 */
export const LAYOUT_PREFIX = "layout:";

/** Whether a workspace row is a launch configuration rather than the saved session. */
export function isLayoutId(id: string): boolean {
  return id.startsWith(LAYOUT_PREFIX);
}

/** A fresh id for a configuration about to be saved. */
export function newLayoutId(): string {
  return `${LAYOUT_PREFIX}${crypto.randomUUID()}`;
}

/**
 * A named arrangement, as it is stored and as it is opened.
 *
 * `id` and `name` are the two columns the workspace table already has beside the JSON,
 * so they are carried here rather than serialised twice — a name edited in one place
 * and stale in the other is the failure that costs.
 */
export interface LaunchConfiguration extends SessionSnapshot, TemplateFields {
  id: string;
  name: string;
  /**
   * The project root the window had when this was saved (spec 051, US7), or absent for a
   * configuration saved before layouts had a project. A field of the JSON the `workspaces`
   * table already stores, so it needs no column and does not move `SESSION_VERSION`, for
   * the reason `name` and `backendId` did not.
   */
  projectRoot?: string;
}

/** Every stored configuration, and every row that could not be read as one. */
export interface SavedLayouts {
  configurations: LaunchConfiguration[];
  /**
   * One sentence per row that is stored as a layout and did not parse as one.
   *
   * Named and kept rather than skipped, on the same principle as
   * `SavedConnections.unreadable`: a list that quietly drops what it cannot read is a
   * list that says the user never saved the thing they are looking for.
   */
  unreadable: string[];
}

/** What {@link toTabs} hands the workspace, with the caveats it could not resolve. */
export interface LaunchPlan extends RestorePlan {
  /**
   * One sentence per terminal profile this configuration names that is not configured
   * any more. Empty when everything it names is present.
   */
  missingProfiles: string[];
}

/**
 * Build a configuration from the workspace as it stands.
 *
 * `commands` is keyed by the *current* pane ids, which are the ids `buildSnapshot`
 * writes, so the form that collects them can key its inputs off the panes it displayed.
 * A command that is only whitespace is dropped rather than stored, because an empty
 * command line typed at a prompt is indistinguishable from Tervin having done nothing
 * and would be a feature that appears not to work.
 *
 * `savedAt` and `id` are passed in rather than generated here for the reason
 * `buildSnapshot` takes its timestamp: a test can then assert the whole value.
 */
export function fromWorkspace(
  source: SnapshotSource,
  meta: {
    id: string;
    name: string;
    savedAt: string;
    commands?: Record<string, string>;
    /** The project it belongs to; listed first while the window is in that project. */
    projectRoot?: string | null;
    /** One tab rather than the whole workspace: "Save this tab as a layout". */
    tabId?: string;
  },
): LaunchConfiguration {
  const scoped = meta.tabId
    ? {
        ...source,
        // With what floats over it, which is part of how it stands.
        tabs: source.tabs.filter(
          (t) => t.id === meta.tabId || (t.aside?.kind === "float" && t.aside.over === meta.tabId),
        ),
        activeTabId: meta.tabId,
      }
    : source;
  // Without the Threads: which agent session was seen in a pane is about the pane before a
  // restart (spec 055), and a layout opened next week has no such pane to say it about.
  const snapshot = buildSnapshot({ ...scoped, threads: undefined }, meta.savedAt);
  return {
    ...snapshot,
    id: meta.id,
    name: meta.name,
    ...(meta.projectRoot ? { projectRoot: meta.projectRoot } : {}),
    panes: snapshot.panes.map((pane) => {
      const command = meta.commands?.[pane.id]?.trim();
      // A file has no prompt for it, and a template would wait for one for good.
      return command && !pane.content ? { ...pane, command } : pane;
    }),
  };
}

/**
 * Read a stored row back, or null when it is not a usable configuration.
 *
 * The id and the name come from their own columns rather than out of the JSON: they are
 * what the row is found and renamed by, and reading them from two places is how the two
 * copies drift. A row whose name column is empty falls back to its id — unusable to
 * click on, but visible, which is what makes it possible to forget it.
 */
export function parseLayout(
  id: string,
  name: string,
  json: string | null | undefined,
): LaunchConfiguration | null {
  const snapshot = parseSnapshot(json);
  if (!snapshot) return null;
  // `parseSnapshot` read the JSON and knows nothing of projects, so the one field it does
  // not carry is read here, and only as a non-empty string.
  const raw = JSON.parse(json!) as { projectRoot?: unknown };
  const { projectRoot } = raw;
  const asks = templateFields(raw);
  // Named as unreadable rather than opened with a question unasked.
  if ("problem" in asks) return null;
  return {
    ...snapshot,
    ...asks.fields,
    id,
    name: name.trim() || id,
    ...(typeof projectRoot === "string" && projectRoot ? { projectRoot } : {}),
  };
}

/**
 * A directory saved under one project root, at the same place under another.
 *
 * What makes a layout saved in one clone open in a second clone's own directories. A path
 * outside the old root is left as it was: it was never the project's (US7 AS3). Lexical
 * only, so `/projector` is not inside `/proj`.
 */
export function rebase(cwd: string, from: string | undefined, to: string | null | undefined): string {
  if (!from || !to || from === to) return cwd;
  if (cwd === from) return to;
  return cwd.startsWith(`${from}/`) ? `${to}${cwd.slice(from.length)}` : cwd;
}

/** A pane with its folder, and the file it shows, at the same place under another root. */
export function rebasePane(pane: SavedPane, from: string | undefined, to: string | null | undefined): SavedPane {
  const { content } = pane;
  return {
    ...pane,
    cwd: rebase(pane.cwd, from, to),
    ...(content?.kind === "file" ? { content: { ...content, path: rebase(content.path, from, to) } } : {}),
  };
}

/**
 * The configurations in the order they are offered: the current project's first, then
 * every other, each keeping the order it had (US7 AS2).
 */
export function currentProjectFirst(
  configs: LaunchConfiguration[],
  projectRoot: string | null,
): LaunchConfiguration[] {
  const ours = (c: LaunchConfiguration) => Boolean(projectRoot) && c.projectRoot === projectRoot;
  return [...configs.filter(ours), ...configs.filter((c) => !ours(c))];
}

/** A project's name as a row says it: the root's last segment, or nothing for none. */
export function projectName(projectRoot: string | undefined): string | null {
  return projectRoot ? (projectRoot.split("/").filter(Boolean).at(-1) ?? projectRoot) : null;
}

/**
 * Every terminal profile this configuration names that is no longer configured, said
 * in full.
 *
 * Grouped by profile and naming the panes, because three panes opened from one profile
 * is the ordinary case and three identical sentences is noise that gets ignored.
 *
 * What the sentence must not do is imply the panes are broken. A layout carries each
 * pane's program, arguments, directory and environment itself — they were saved with
 * it — so a deleted profile costs the theme and the font and nothing else. Saying more
 * than that would send someone looking for a problem that is not there; saying nothing
 * would let a pane come back in the wrong colours with no explanation anywhere.
 *
 * `null` for `knownProfileIds` means `terminals.toml` has not been read — at first
 * render, or after a read that failed — and produces no sentences at all. Treating an
 * unread set as an empty one would announce that every profile in the file had been
 * deleted, which is a claim about a file nothing has looked at.
 */
export function unavailableProfiles(
  config: LaunchConfiguration,
  knownProfileIds: string[] | null,
): string[] {
  if (!knownProfileIds) return [];
  const known = new Set(knownProfileIds);
  const byProfile = new Map<string, string[]>();

  for (const pane of config.panes) {
    if (!pane.profileId || known.has(pane.profileId)) continue;
    byProfile.set(pane.profileId, [...(byProfile.get(pane.profileId) ?? []), pane.title]);
  }

  return [...byProfile].map(
    ([profileId, titles]) =>
      `The terminal profile ${profileId} is no longer in terminals.toml, so ` +
      `${listSentence(titles)} in “${config.name}” open without its theme and font. What ` +
      `they run is unaffected: the command, directory and environment were saved with ` +
      `the configuration.`,
  );
}

/**
 * Turn a configuration into the tabs and panes to create.
 *
 * `planRestore` does the whole structural half already, and this adds the one thing a
 * launch has that a restore does not: a configuration is opened against a machine that
 * may have changed since it was written, and what it names and cannot find has to
 * arrive with the plan rather than being discovered pane by pane afterwards.
 */
export function toTabs(
  config: LaunchConfiguration,
  knownProfileIds: string[] | null,
  freshId: (saved: SavedPane) => string,
  /** The window's project root now: a pane under the saved root opens under this one. */
  projectRoot: string | null = null,
): LaunchPlan {
  const panes = config.panes.map((pane) => rebasePane(pane, config.projectRoot, projectRoot));
  return {
    ...planRestore({ ...config, panes }, freshId),
    missingProfiles: unavailableProfiles(config, knownProfileIds),
  };
}

/** "a", "a and b", "a, b and c" — panes named in a sentence rather than a list. */
function listSentence(names: string[]): string {
  const quoted = names.map((name) => `“${name}”`);
  if (quoted.length <= 1) return quoted[0] ?? "";
  return `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
}

// ---------------------------------------------------------------- committed layouts (US10)

/**
 * A sentence the review of a committed layout draws (spec 051, T041).
 *
 * The window's own words are strings; every piece of text the file or the host supplied is an
 * `{ untrusted }` part, never concatenated into those words, so the review can draw each part
 * through {@link visibleRuns} in an isolate of its own (review round 3, (b)7). `ltr` marks a
 * directory, the root or a host's sentence, which are drawn in a left-to-right isolate; a label
 * (a title, a name, an id) is drawn in one whose direction is its own.
 */
export type ReviewText = (string | { untrusted: string; ltr?: true })[];

/** One pane of a committed layout as the review draws it. */
export interface CommittedPaneReview {
  id: string;
  title: string;
  name?: string;
  /** The directory as the file wrote it, empty for none. */
  cwd: string;
  /** Where its shell starts, or null while the host has not answered for its directory. */
  opensAt: string | null;
  /** Why that is not where the file said, or null when it is. */
  fallback: ReviewText | null;
  /** The command as the file wrote it, shown whether or not it will be typed. */
  command: string | null;
  /** Why it will not be typed, or null when it will. */
  commandRefused: ReviewText | null;
  /** Why the pane opens named Shell rather than as the file named it, or null. */
  renamed: ReviewText | null;
  /** Every forbidden field the raw pane carried, whatever its value. */
  dropped: string[];
}

/** What {@link fromCommitted} answers: the review, and the snapshot Open would open. */
export interface CommittedReview {
  /** Reasons the file opens nothing at all; empty when it can. */
  refused: ReviewText[];
  /** Sentences about its structure: a pane two tabs named, a share that was not a fraction. */
  notes: ReviewText[];
  /** Relative directories of the panes that open that the host has not answered for yet. */
  unresolved: string[];
  /** The panes that open, in the order they open. */
  panes: CommittedPaneReview[];
  /**
   * Null while the file is refused whole or a relative directory is unanswered. A refused
   * command or a directory fallback leaves it set: each opens as the review says. It carries
   * no `projectRoot` and only absolute directories, so `toTabs` moves none of them to whatever
   * project the window is in when it opens (review round 3, (b)8).
   */
  config: LaunchConfiguration | null;
  /** What it asks before it may open (#982). `config` never carries it: see `lib/templates`. */
  asks: TemplateFields;
}

/**
 * How a committed pane's every field is read, typed over `SavedPane`'s keys so a field added
 * there does not compile until it is classified here (review round 1, finding 10).
 *
 * `kept` is copied; `directory` is decided by {@link fromCommitted} and the host; `dropped`
 * names what would choose what runs or what it runs with, which a file arriving with
 * `git clone` may not (constitution principle III), and is named on the review whatever its
 * value.
 */
export const COMMITTED_PANE_FIELDS = {
  id: "kept",
  title: "kept",
  name: "kept",
  command: "kept",
  cwd: "directory",
  // A clone does not choose which file or whose conversation opens: the pane is a terminal in its
  // directory.
  content: "dropped",
  program: "dropped",
  args: "dropped",
  env: "dropped",
  variableSet: "dropped",
  profileId: "dropped",
  remote: "dropped",
  backendId: "dropped",
  // A record of an agent seen in a pane before a restart (spec 055), which only a session
  // snapshot writes. A file has no business carrying one, so it is named and not opened.
  agentSession: "dropped",
  heldCommand: "dropped",
} as const satisfies Record<keyof SavedPane, "kept" | "dropped" | "directory">;

const DROPPED_FIELDS = Object.keys(COMMITTED_PANE_FIELDS).filter(
  (field) => COMMITTED_PANE_FIELDS[field as keyof SavedPane] === "dropped",
);

/**
 * At most this many pane definitions: the review lists every pane's directory and command,
 * and consent to a list nobody reads is not consent (`MAX_FILE_TRIGGERS`' argument).
 */
const MAX_COMMITTED_PANES = 32;
/**
 * At most this many tree nodes across the file. A normalised tree of 32 panes has 31 splits;
 * the rest is room for the single-child and same-direction splits a hand-edited file carries
 * and `normalise` removes.
 */
const MAX_COMMITTED_NODES = 128;
/**
 * At most this deep, a root at 0. At even shares each level halves one axis, so 16 levels is
 * 1/256 of the tab each way, about 15 pixels of a 3840-pixel display: no terminal. An
 * illustration of scale, not a proof (review round 2). Checked before anything recurses,
 * which is what stops a file nesting 3,000 levels from overflowing `fromShape`.
 */
const MAX_COMMITTED_DEPTH = 16;

/**
 * The code points the review draws as a visible `U+XXXX` rather than as themselves: controls,
 * format characters, separators, every space but U+0020, surrogates, unassigned and
 * default-ignorable code points (review round 3), and two that draw blank in the fonts this
 * window uses, U+2800 and U+FFFC (rounds 4 and 5). Over the engine's own Unicode data, so it
 * is one expression and not a list somebody keeps.
 */
const ESCAPED =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800\uFFFC]|[^\P{Zs}\x20]/u;

/**
 * What refuses a committed command, each class with the reason the review gives. Refused at
 * the review only: the first is also refused at delivery by `writeToPane` (#190); the other
 * three are not terminal controls, and change what is drawn or what is typed.
 */
const COMMITTED_REFUSED: [RegExp, string][] = [
  [/\p{Cc}/u, "a control character, which a line editor reads as a key"],
  [
    /\p{Bidi_Control}/u,
    "a bidirectional formatting character, which changes the order the command is drawn in",
  ],
  [/[\u2028\u2029]/u, "a line or paragraph separator, which a view can draw as a line end"],
  [/\p{Cs}/u, "a lone surrogate, half of a character, which would be typed as U+FFFD"],
];

/** `U+XXXX`, at least four hex digits. */
function hex(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

/** One stretch of drawn text: as itself, or one code point drawn as its `U+XXXX` escape. */
export type Run = string | { escape: string };

/**
 * Text from a committed layout or the host as the review draws it: the stretches drawn as
 * themselves, and one escape per code point of {@link ESCAPED}. Nothing is removed or
 * replaced, so what is typed is what the file wrote. A workflow step keeps its line breaks:
 * its preview draws one line per command line.
 */
export function visibleRuns(text: string, preserveNewlines = false): Run[] {
  const runs: Run[] = [];
  let plain = "";
  for (const ch of text) {
    if ((preserveNewlines && ch === "\n") || !ESCAPED.test(ch)) {
      plain += ch;
      continue;
    }
    if (plain) runs.push(plain);
    plain = "";
    runs.push({ escape: hex(ch.codePointAt(0)!) });
  }
  if (plain) runs.push(plain);
  return runs;
}

/**
 * A command's or a directory's code points in the order they are typed or used, or null when
 * it is printable ASCII only. The logical view of text whose drawn order can differ from its
 * typed one, and the name of every character no font is trusted to draw (review rounds 3, 5).
 * One entry per code point: an astral character is one, not two halves.
 */
export function codePoints(text: string): string[] | null {
  return /^[\x20-\x7e]*$/.test(text) ? null : [...text].map((ch) => hex(ch.codePointAt(0)!));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether `..` takes a relative directory above where it starts, read lexically. */
function climbsOut(dir: string): boolean {
  let depth = 0;
  for (const segment of dir.split("/")) {
    if (segment === "..") depth -= 1;
    else if (segment && segment !== ".") depth += 1;
    if (depth < 0) return true;
  }
  return false;
}

/** Why a committed command will not be typed, naming every refused code point, or null. */
function commandRefusal(command: string): ReviewText | null {
  const named = new Map<string, string>();
  for (const ch of command) {
    const refused = COMMITTED_REFUSED.find(([class_]) => class_.test(ch));
    const code = hex(ch.codePointAt(0)!);
    if (refused && !named.has(code)) named.set(code, `${code}, ${refused[1]}`);
  }
  if (named.size === 0) return null;
  return [`Not typed: it holds ${[...named.values()].join("; and ")}. The pane opens with nothing typed.`];
}

/** A label the file wrote, quoted in a sentence. */
function label(text: string): ReviewText {
  return ["“", { untrusted: text }, "”"];
}

/** "Tab 2, “two”," as a sentence starts one. */
function tabAt(index: number, title: string): ReviewText {
  return [`Tab ${index + 1}, `, ...label(title), ","];
}

/**
 * Read a committed `.tervin/layouts/*.json` (spec 051, US10): the review it is shown as, and the
 * configuration Open would open. Pure, and the only reader of a committed layout's panes.
 *
 * `root` is the canonical repository root the read route answered with, and `answers` the
 * directory route's answers for the relative directories this asked about (`unresolved`).
 *
 * In order: the file's shape and its bounds, before anything recurses (review-gate.md (b)4),
 * the first failure refusing it whole; then each pane from its raw object by
 * {@link COMMITTED_PANE_FIELDS}; its command against {@link COMMITTED_REFUSED}; its directory,
 * at the root unless the host resolved it; and the notes, about the structure `planRestore`
 * will collapse. A label holding a code point of the escape set opens as Shell (round 4).
 */
export function fromCommitted(
  text: string,
  root: string,
  answers: DirectoryAnswer[] = [],
  /** What `root` is, for the sentences: a template can open in a folder somebody chose. */
  place = "the repository root",
): CommittedReview {
  const whole = (why: ReviewText): CommittedReview => ({
    refused: [why],
    notes: [],
    unresolved: [],
    panes: [],
    config: null,
    asks: {},
  });

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return whole(["This layout is not valid JSON, so nothing in it opens."]);
  }
  if (!isRecord(raw) || typeof raw.version !== "number" || raw.version > SESSION_VERSION) {
    return whole(["This layout does not name a layout version this build reads, so nothing in it opens."]);
  }
  const asked = templateFields(raw);
  if ("problem" in asked) return whole([`This layout's ${asked.problem}, so nothing in it opens.`]);
  if (!Array.isArray(raw.panes)) return whole(["This layout has no list of panes, so nothing in it opens."]);
  if (raw.panes.length > MAX_COMMITTED_PANES) {
    return whole([
      `This layout defines more than ${MAX_COMMITTED_PANES} panes (${raw.panes.length}), so nothing in it ` +
        `opens: the review lists every pane, and a list that long is not one anybody reads.`,
    ]);
  }
  const defined = new Map<string, Record<string, unknown>>();
  for (const [index, entry] of raw.panes.entries()) {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) {
      return whole([`Pane ${index + 1} of this layout has no id, so nothing in it opens.`]);
    }
    // `planRestore` keys panes by id and the last definition wins, so a review drawn from the
    // list would show a command that is not the one typed (review round 3, (e)).
    if (defined.has(entry.id)) {
      return whole([
        "This layout defines the pane ",
        ...label(entry.id),
        " more than once, so nothing in it opens: the review could not say which definition would.",
      ]);
    }
    defined.set(entry.id, entry);
  }
  if (!Array.isArray(raw.tabs)) return whole(["This layout has no list of tabs, so nothing in it opens."]);
  const tabs: { raw: Record<string, unknown>; tree: string; shape: unknown }[] = [];
  for (const [index, entry] of raw.tabs.entries()) {
    let shape: unknown;
    try {
      if (!isRecord(entry) || typeof entry.tree !== "string") throw new Error("no tree");
      shape = JSON.parse(entry.tree);
    } catch {
      return whole([`Tab ${index + 1} of this layout has no tree that parses, so nothing in it opens.`]);
    }
    tabs.push({ raw: entry as Record<string, unknown>, tree: entry.tree as string, shape });
  }

  // Every value `fromShape`'s `rebuild` would be called on, walked with a stack in file order
  // and counted before anything is pruned, across every tab. Nodes are checked before depth,
  // so a node past both is refused for the count (review round 4, E).
  const leaves: string[][] = tabs.map(() => []);
  const behind = new Set<number>();
  let nodes = 0;
  for (const [index, tab] of tabs.entries()) {
    const stack: [unknown, number][] = [[tab.shape, 0]];
    while (stack.length > 0) {
      const [node, depth] = stack.pop()!;
      if (++nodes > MAX_COMMITTED_NODES) {
        return whole([`This layout's trees hold more than ${MAX_COMMITTED_NODES} nodes, so nothing in it opens.`]);
      }
      if (depth > MAX_COMMITTED_DEPTH) {
        return whole([
          `Tab ${index + 1}'s tree is nested more than ${MAX_COMMITTED_DEPTH} levels deep, so nothing in this layout opens.`,
        ]);
      }
      if (!isRecord(node)) continue;
      if (node.type === "leaf" && typeof node.paneId === "string") leaves[index]!.push(node.paneId);
      else if (node.type === "split" && Array.isArray(node.children)) {
        if (typeof node.front === "string") behind.add(index);
        for (let child = node.children.length - 1; child >= 0; child--) {
          stack.push([node.children[child], depth + 1]);
        }
      }
    }
  }

  // Bounded now, so the trees can be read as `planRestore` will: a pane belongs to the first
  // tab whose tree names it.
  const titleOf = (tab: Record<string, unknown>) =>
    typeof tab.title === "string" && tab.title ? tab.title : "Shell";
  const owner = new Map<string, number>();
  const opening: string[] = [];
  for (const [index, ids] of leaves.entries()) {
    for (const id of ids) {
      if (defined.has(id) && !owner.has(id)) {
        owner.set(id, index);
        opening.push(id);
      }
    }
  }

  const notes: ReviewText[] = [];
  // Numbered as `byWindow` opens them: by the tabs that are left with a pane.
  const windows = [...new Set([...owner.values()].map((index) => windowOf(tabs[index]!.raw.window)))].sort((a, b) => a - b);
  for (const [index, tab] of tabs.entries()) {
    const title = titleOf(tab.raw);
    const ids = leaves[index]!;
    const holds = ids.some((id) => owner.get(id) === index);
    let empty = !holds;
    const notOpened = () => {
      const said = empty ? " This tab holds no other pane, so it is not opened." : "";
      empty = false;
      return said;
    };
    const lost = [...new Set(ids.filter((id) => defined.has(id) && owner.get(id)! < index))];
    if (lost.length > 0) {
      notes.push([
        ...tabAt(index, title),
        " names ",
        ...lost.flatMap((id, i) => [
          ...(i > 0 ? ["; and "] : []),
          ...label(id),
          ", which ",
          ...tabAt(owner.get(id)!, titleOf(tabs[owner.get(id)!]!.raw)).slice(0, -1),
          " holds",
        ]),
        `. A pane opens in one tab only, so it opens there.${notOpened()}`,
      ]);
    }
    const missing = [...new Set(ids.filter((id) => !defined.has(id)))];
    if (missing.length > 0) {
      notes.push([
        ...tabAt(index, title),
        " names ",
        ...missing.flatMap((id, i) => [...(i > 0 ? [", "] : []), ...label(id)]),
        `, which this layout does not define, so that part of its tree is left out.${notOpened()}`,
      ]);
    }
    if (ids.length === 0) notes.push([...tabAt(index, title), " holds no pane, so it is not opened."]);
    if (holds) {
      if (windows.indexOf(windowOf(tab.raw.window)) > 0) {
        const number = windows.indexOf(windowOf(tab.raw.window)) + 1;
        notes.push([...tabAt(index, title), ` opens in another window, number ${number} of this layout.`]);
      }
      if (behind.has(index)) {
        notes.push([
          ...tabAt(index, title),
          " puts panes behind one another in one split, so not every pane listed here is seen when it opens.",
        ]);
      }
      for (let i = 0; i < unevenSplits(tab.shape, index, owner); i++) {
        notes.push([
          ...tabAt(index, title),
          " has a split whose written shares are not one positive number for each part it holds, so that split is laid out in equal shares.",
        ]);
      }
      if (visibleRuns(title).some((run) => typeof run !== "string")) {
        notes.push([...tabAt(index, title), " has a title holding a code point drawn as an escape here, so it opens titled Shell."]);
      }
    }
  }
  for (const id of defined.keys()) {
    if (!leaves.some((ids) => ids.includes(id))) {
      notes.push(["The pane ", ...label(id), " is defined and no tab names it, so it does not open."]);
    }
  }

  const unresolved: string[] = [];
  const panes = opening.map((id): CommittedPaneReview => {
    const pane = defined.get(id)!;
    const title = typeof pane.title === "string" && pane.title ? pane.title : "Shell";
    const name = typeof pane.name === "string" && pane.name.trim() ? pane.name : undefined;
    const command = typeof pane.command === "string" && pane.command ? pane.command : null;
    const commandRefused = command === null ? null : commandRefusal(command);
    const typedThere = command !== null && commandRefused === null;
    const tail = typedThere ? ", and its command is typed there." : ".";
    const cwd = typeof pane.cwd === "string" ? pane.cwd : "";
    const atRoot = (why: ReviewText): ReviewText => [...why, { untrusted: root, ltr: true }, tail];

    let opensAt: string | null = root;
    let fallback: ReviewText | null = null;
    if (cwd.startsWith("/")) {
      fallback = atRoot([{ untrusted: cwd, ltr: true }, ` is absolute, so this pane opens at ${place}, `]);
    } else if (climbsOut(cwd)) {
      fallback = atRoot([
        { untrusted: cwd, ltr: true },
        ` climbs out of the repository, so this pane opens at ${place}, `,
      ]);
    } else if (cwd) {
      const answer = answers.find((a) => a.written === cwd);
      if (!answer) {
        opensAt = null;
        if (!unresolved.includes(cwd)) unresolved.push(cwd);
      } else if ("resolved" in answer) {
        opensAt = answer.resolved;
      } else {
        fallback = atRoot([{ untrusted: answer.sentence, ltr: true }, ` This pane opens at ${place}, `]);
      }
    }

    const escaped = (text: string | undefined) =>
      text !== undefined && visibleRuns(text).some((run) => typeof run !== "string");
    const renamed: ReviewText | null =
      escaped(title) || escaped(name)
        ? [
            "Its name or title holds a code point drawn as an escape here, so it opens named Shell, " +
              "rather than carry that into its header and the tab strip.",
          ]
        : null;

    return {
      id,
      title,
      ...(name !== undefined ? { name } : {}),
      cwd,
      opensAt,
      fallback,
      command,
      commandRefused,
      renamed,
      dropped: DROPPED_FIELDS.filter((field) => field in pane),
    };
  });

  const refused: ReviewText[] =
    panes.length === 0 ? [["No tab in this layout holds a pane that can open, so nothing opens."]] : [];
  const config: LaunchConfiguration | null =
    refused.length > 0 || unresolved.length > 0
      ? null
      : {
          version: SESSION_VERSION,
          savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "",
          id: typeof raw.id === "string" && raw.id ? raw.id : "layout:committed",
          name: typeof raw.name === "string" && raw.name ? raw.name : "Committed layout",
          activeTabIndex:
            typeof raw.activeTabIndex === "number" && raw.activeTabIndex >= 0 ? raw.activeTabIndex : 0,
          tabs: tabs.map(({ raw: tab, tree }) => {
            const title = titleOf(tab);
            return {
              title: visibleRuns(title).some((run) => typeof run !== "string") ? "Shell" : title,
              tree,
              activePaneId: typeof tab.activePaneId === "string" ? tab.activePaneId : null,
              ...(windowOf(tab.window) ? { window: windowOf(tab.window) } : {}),
              ...(tab.front === true ? { front: true as const } : {}),
            };
          }),
          panes: panes.map((pane) => ({
            id: pane.id,
            title: pane.renamed ? "Shell" : pane.title,
            ...(pane.name !== undefined && !pane.renamed ? { name: pane.name } : {}),
            cwd: pane.opensAt!,
            ...(pane.command !== null && pane.commandRefused === null ? { command: pane.command } : {}),
          })),
        };

  return { refused, notes, unresolved, panes, config, asks: asked.fields };
}

/**
 * How many splits of a tree that opens are laid out equally because a share written for a
 * part that survives is not one finite positive number. Computed on the surviving split, as
 * `fromShape` builds it, so a bad share belonging to a part that is left out is not said to
 * have changed anything (review round 4, D). Recursive, and called only on a tree the bounds
 * above have already held to 16 levels.
 */
function unevenSplits(shape: unknown, tab: number, owner: Map<string, number>): number {
  const seen = new Set<string>();
  let uneven = 0;
  const survives = (node: unknown): boolean => {
    if (!isRecord(node)) return false;
    if (node.type === "leaf" && typeof node.paneId === "string") {
      if (owner.get(node.paneId) !== tab || seen.has(node.paneId)) return false;
      seen.add(node.paneId);
      return true;
    }
    if (node.type !== "split" || !Array.isArray(node.children)) return false;
    const sizes: unknown[] = Array.isArray(node.sizes) ? node.sizes : [];
    const kept = node.children.map(survives).flatMap((ok, i) => (ok ? [sizes[i]] : []));
    const fine = (s: unknown) => typeof s === "number" && Number.isFinite(s) && s > 0;
    if (kept.length > 1 && !kept.every(fine)) uneven += 1;
    return kept.length > 0;
  };
  survives(shape);
  return uneven;
}
