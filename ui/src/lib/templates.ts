/**
 * Tab templates: a layout that asks before it opens, and one that holds several windows (#982).
 *
 * A template is a {@link LaunchConfiguration} with `questions`, `opensIn`, or both, so there is no
 * second model of a pane and a layout saved before either field reads as it did. The host puts the
 * answers into the commands (`template_fill`); nothing here writes shell text.
 */

import * as api from "./api";
import { visibleRuns, type LaunchConfiguration } from "./layouts";
import { buildSnapshot, SESSION_VERSION, type SavedPane, type SessionSnapshot, type SnapshotSource } from "./session";
import { deserialise, listPanes } from "./panes";

export const QUESTION_KINDS = ["text", "folder", "branch", "host"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export interface Question {
  name: string;
  kind: QuestionKind;
  description?: string;
  default?: string;
  choices?: string[];
}

/** What makes a layout a template. Both absent, or empty, is a layout that opens as it is. */
export interface TemplateFields {
  questions?: Question[];
  /** A folder asked for each time, or a new Git worktree, in place of where it was saved. */
  opensIn?: "folder" | "worktree";
}

/** More fields than fit a dialog are not answered with care. */
const MAX_QUESTIONS = 16;

/** The names of the questions `opensIn` asks by itself. A template's own of that name gives way. */
const OPENS_IN_NAMES = { folder: ["folder"], worktree: ["branch", "base"] };

const plain = (text: unknown): text is string =>
  typeof text === "string" && visibleRuns(text).every((run) => typeof run === "string");

/**
 * The template fields of a layout read from JSON, or why they are not usable. All or nothing: a
 * question left out would leave its place standing in a command somebody is about to run.
 */
export function templateFields(raw: Record<string, unknown>): { fields: TemplateFields } | { problem: string } {
  const { questions, opensIn } = raw;
  if (opensIn !== undefined && opensIn !== "folder" && opensIn !== "worktree") {
    return { problem: "`opensIn` is neither `folder` nor `worktree`" };
  }
  const place = opensIn ? { opensIn: opensIn as TemplateFields["opensIn"] } : {};
  if (questions === undefined) return { fields: place };
  if (!Array.isArray(questions) || questions.length > MAX_QUESTIONS) {
    return { problem: `\`questions\` is not a list of at most ${MAX_QUESTIONS}` };
  }
  const read: Question[] = [];
  for (const [index, entry] of questions.entries()) {
    const wrong = (why: string) => ({ problem: `question ${index + 1} ${why}` });
    if (typeof entry !== "object" || entry === null) return wrong("is not a question");
    const q = entry as Record<string, unknown>;
    if (typeof q.name !== "string" || !/^[\p{L}\p{N}_-]{1,64}$/u.test(q.name)) return wrong("has no usable `name`");
    if (read.some((other) => other.name === q.name)) return wrong("has the name of an earlier one");
    const kind = q.kind ?? "text";
    if (!QUESTION_KINDS.includes(kind as QuestionKind)) return wrong("has a `kind` Tervin does not know");
    if ("choices_command" in q) return wrong("has a `choices_command`, which a layout's question cannot have");
    for (const key of ["description", "default"] as const) {
      if (q[key] !== undefined && !plain(q[key])) return wrong(`has a \`${key}\` that is not plain text`);
    }
    if (q.choices !== undefined && !(Array.isArray(q.choices) && q.choices.length <= 500 && q.choices.every(plain))) {
      return wrong("has `choices` that are not a list of plain text");
    }
    read.push({
      name: q.name,
      kind: kind as QuestionKind,
      ...(q.description ? { description: q.description as string } : {}),
      ...(q.default ? { default: q.default as string } : {}),
      ...(q.choices ? { choices: q.choices as string[] } : {}),
    });
  }
  return { fields: { ...place, ...(read.length > 0 ? { questions: read } : {}) } };
}

/** Whether a layout has something to ask before it may open. */
export function asksFirst(fields: TemplateFields): boolean {
  return Boolean(fields.opensIn || fields.questions?.length);
}

/** Every question, the ones `opensIn` asks first. */
export function questionsOf(fields: TemplateFields): Question[] {
  const own = fields.questions ?? [];
  if (!fields.opensIn) return own;
  const names = OPENS_IN_NAMES[fields.opensIn];
  const asked: Question[] = names.map((name) => ({ name, kind: name === "folder" ? "folder" : "branch" }));
  return [...asked, ...own.filter((q) => !names.includes(q.name))];
}

/** Whether a question is the new worktree's branch, which no list of branches can answer. */
export const asksNewBranch = (fields: TemplateFields, q: Question): boolean =>
  fields.opensIn === "worktree" && q.name === "branch";

/** Ask the host for the filled commands, and where the template would open. Nothing is written. */
export function fillTemplate(
  fields: TemplateFields,
  commands: string[],
  values: Record<string, string>,
  dirs: string[] = [],
): Promise<api.TemplateFilled> {
  // A base left empty is the commit checked out now.
  const answers = questionsOf(fields)
    .filter((q) => !(fields.opensIn === "worktree" && q.name === "base" && !values.base?.trim()))
    .map((q) => ({ name: q.name, kind: q.kind, value: values[q.name] ?? "" }));
  const opensIn: api.TemplateOpensIn | null =
    fields.opensIn === "folder"
      ? { kind: "folder", question: "folder" }
      : fields.opensIn === "worktree"
        ? { kind: "worktree", branch: "branch", base: values.base?.trim() ? "base" : null }
        : null;
  return api.templateFill(commands, answers, opensIn, dirs);
}

/** The commands of a layout's panes, in the order {@link withCommands} puts them back. */
export const commandsOf = (config: LaunchConfiguration): string[] =>
  config.panes.flatMap((pane) => (pane.command ? [pane.command] : []));

/** A template with its questions answered: a plain layout, its panes under `root` when it has one. */
export function answered(config: LaunchConfiguration, commands: string[], root: string | null): LaunchConfiguration {
  const { questions: _asked, opensIn: _where, projectRoot: from, ...plainLayout } = config;
  let next = 0;
  const panes = config.panes.map((pane) => {
    const filled: SavedPane = pane.command ? { ...pane, command: commands[next++]! } : { ...pane };
    if (root === null) return filled;
    // Outside the saved project it was never the project's, and stays where it is.
    if (!from) filled.cwd = root;
    else if (pane.cwd === from || pane.cwd.startsWith(`${from}/`)) filled.cwd = root + pane.cwd.slice(from.length);
    return filled;
  });
  // The saved root is kept where nothing moved it, so a second clone still opens in its own folders.
  return { ...plainLayout, panes, ...(root === null && from ? { projectRoot: from } : {}) };
}

/** Text of a committed layout with its commands filled, read next by `fromCommitted` like any other. */
export function withCommands(text: string, commands: string[]): string {
  let next = 0;
  return mapCommands(text, () => commands[next++]!);
}

/** Every command in a committed layout's text, in the file's order. */
export function committedCommands(text: string): string[] {
  const found: string[] = [];
  mapCommands(text, (command) => (found.push(command), command));
  return found;
}

function mapCommands(text: string, change: (command: string) => string): string {
  const raw = JSON.parse(text) as { panes: Record<string, unknown>[] };
  for (const pane of raw.panes) {
    if (typeof pane.command === "string" && pane.command) pane.command = change(pane.command);
  }
  return JSON.stringify(raw);
}

// ---------------------------------------------------------------- several windows

/** What a layout opens in one window: its tabs, and only the panes they hold. */
export function byWindow(config: LaunchConfiguration): LaunchConfiguration[] {
  const windows = [...new Set(config.tabs.map((tab) => tab.window ?? 0))].sort((a, b) => a - b);
  if (windows.length < 2) return [config];
  const active = config.tabs[config.activeTabIndex];
  // A pane belongs to the first tab that names it, as in `planRestore`: in two windows it would
  // open, and start its command, twice.
  const owner = new Map<string, number>();
  for (const tab of config.tabs) {
    const tree = deserialise(tab.tree, (id) => id);
    for (const id of tree ? listPanes(tree) : []) if (!owner.has(id)) owner.set(id, tab.window ?? 0);
  }
  return windows.map((window) => {
    const tabs = config.tabs.filter((tab) => (tab.window ?? 0) === window);
    return {
      ...config,
      tabs: tabs.map(({ window: _in, ...tab }) => tab),
      panes: config.panes.filter((pane) => owner.get(pane.id) === window),
      activeTabIndex: Math.max(0, active ? tabs.indexOf(active) : 0),
    };
  });
}

/** What a new window is handed: a layout, whether its reviewed commands start, or just a folder. */
export interface WindowOpening {
  layout?: LaunchConfiguration;
  /** Set only by the press that showed every command, in every window. */
  start?: boolean;
  /** Where a pane opens when its own folder is not in the chosen one. */
  root?: string | null;
  cwd?: string;
}

/** Take what this window was opened with. Null for the first window, a restored one and a reload. */
export async function takeOpening(): Promise<WindowOpening | null> {
  const text = await api.windowOpeningTake().catch(() => null);
  return text ? (JSON.parse(text) as WindowOpening) : null;
}

/** How long another window has to answer: it only reads its own store. */
const WINDOW_ANSWER_MS = 3_000;

/** What this window holds, for a layout being saved in another one. */
export const arrangementOf = (state: SnapshotSource): SessionSnapshot =>
  // Without the Threads, for the reason `fromWorkspace` gives.
  buildSnapshot({ ...state, threads: undefined }, "");

/**
 * What every other workspace window on screen holds. Rejects where one does not answer: a layout
 * saved without it would say it holds every window and not.
 */
export async function otherWindows(): Promise<SessionSnapshot[]> {
  const waiting = new Set((await api.workspaceWindows()).filter((label) => label !== api.windowLabel()));
  if (waiting.size === 0) return [];
  const id = crypto.randomUUID();
  const found = new Map<string, SessionSnapshot>();
  let settle: () => void = () => {};
  const all = new Promise<void>((done) => (settle = done));
  const stop = await api.on<api.ArrangementAnswer>(api.ARRANGEMENT_ANSWER_EVENT, (p) => {
    if (p.id !== id || !waiting.has(p.window)) return;
    found.set(p.window, p.arrangement as SessionSnapshot);
    if (found.size === waiting.size) settle();
  });
  try {
    await api.arrangementAsk(id);
    await Promise.race([all, new Promise((late) => setTimeout(late, WINDOW_ANSWER_MS))]);
  } finally {
    stop();
  }
  const silent = [...waiting].filter((label) => !found.has(label));
  if (silent.length > 0) throw new Error(`${silent.join(", ")} did not say what it holds.`);
  return [...waiting].sort().map((label) => found.get(label)!).filter((held) => held.tabs.length > 0);
}

/** What the save form adds to an arrangement: other windows, and what makes it a template. */
export interface LayoutExtras extends TemplateFields {
  others?: SessionSnapshot[];
}

export function withExtras(
  config: LaunchConfiguration,
  commands: Record<string, string>,
  { others = [], questions, opensIn }: LayoutExtras,
): LaunchConfiguration {
  return {
    ...config,
    tabs: [
      ...config.tabs,
      ...others.flatMap((held, i) => held.tabs.map((tab) => ({ ...tab, window: i + 1 }))),
    ],
    panes: [
      ...config.panes,
      ...others.flatMap((held) =>
        held.panes.map((pane) => {
          const command = commands[pane.id]?.trim();
          return command ? { ...pane, command } : pane;
        }),
      ),
    ],
    ...(questions?.length ? { questions } : {}),
    ...(opensIn ? { opensIn } : {}),
  };
}

/** One shell in a new Git worktree: what the action of that name opens. */
export const WORKTREE_TAB: LaunchConfiguration = {
  version: SESSION_VERSION,
  savedAt: "",
  id: "worktree",
  name: "New tab in a Git worktree",
  opensIn: "worktree",
  tabs: [{ title: "Shell", tree: JSON.stringify({ type: "leaf", paneId: "shell" }), activePaneId: "shell" }],
  panes: [{ id: "shell", title: "Shell", cwd: "" }],
  activeTabIndex: 0,
};
