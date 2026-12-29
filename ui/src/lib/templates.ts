/**
 * Tab templates: a layout that asks before it opens, and one that holds several windows (#982).
 *
 * A template is a {@link LaunchConfiguration} with `questions`, `opensIn`, or both, so there is no
 * second model of a pane and a layout saved before either field reads as it did. The host puts the
 * answers into the commands (`template_fill`); nothing here writes shell text.
 */

import * as api from "./api";
import { rebasePane, visibleRuns, type LaunchConfiguration } from "./layouts";
import { buildSnapshot, MAX_LAYOUT_WINDOWS, SESSION_VERSION, type SavedPane, type SessionSnapshot, type SnapshotSource } from "./session";
import { deserialise, listPanes } from "./panes";
import { t } from "./strings";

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
    return { problem: t("templates.opensinIsNeitherFolderNor") };
  }
  const place = opensIn ? { opensIn: opensIn as TemplateFields["opensIn"] } : {};
  if (questions === undefined) return { fields: place };
  if (!Array.isArray(questions) || questions.length > MAX_QUESTIONS) {
    return { problem: t("templates.questionsIsNotAList", { mAXQUESTIONS: MAX_QUESTIONS }) };
  }
  const read: Question[] = [];
  for (const [index, entry] of questions.entries()) {
    const wrong = (why: string) => ({ problem: t("templates.question", { index: index + 1, why }) });
    if (typeof entry !== "object" || entry === null) return wrong(t("templates.isNotAQuestion"));
    const q = entry as Record<string, unknown>;
    if (typeof q.name !== "string" || !/^[\p{L}\p{N}_-]{1,64}$/u.test(q.name)) return wrong(t("templates.hasNoUsableName"));
    if (read.some((other) => other.name === q.name)) return wrong(t("templates.hasTheNameOfAn"));
    const kind = q.kind ?? "text";
    if (!QUESTION_KINDS.includes(kind as QuestionKind)) return wrong(t("templates.hasAKindTervinDoes"));
    if ("choices_command" in q) return wrong(t("templates.hasAChoicesCommandWhich"));
    for (const key of ["description", "default"] as const) {
      if (q[key] !== undefined && !plain(q[key])) return wrong(t("templates.hasAThatIsNot", { key }));
    }
    if (q.choices !== undefined && !(Array.isArray(q.choices) && q.choices.length <= 500 && q.choices.every(plain))) {
      return wrong(t("templates.hasChoicesThatAreNot"));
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

/**
 * A template with its questions answered: a plain layout with every folder said in full, in `root`
 * or, with none, in `project`. It carries no project of its own, so a window that opens it later
 * cannot move a folder that was read.
 */
export function answered(
  config: LaunchConfiguration,
  commands: string[],
  root: string | null,
  project: string | null,
): LaunchConfiguration {
  const { questions: _asked, opensIn: _where, ...plainLayout } = config;
  let next = 0;
  const panes = config.panes.map((pane) => (pane.command ? { ...pane, command: commands[next++]! } : pane));
  // Saved outside any project, it was never the project's: with a root chosen it opens there.
  if (root !== null && !config.projectRoot) {
    return { ...plainLayout, panes: panes.map((pane) => ({ ...pane, cwd: root })) };
  }
  return pinned({ ...plainLayout, panes }, root ?? project);
}

/** `config` with the folders of its project at `project`, and no project left to move them again. */
export function pinned(config: LaunchConfiguration, project: string | null): LaunchConfiguration {
  const { projectRoot, ...rest } = config;
  return { ...rest, panes: config.panes.map((pane) => rebasePane(pane, projectRoot, project)) };
}

/**
 * Whether Open starts a pane's command. Not on another machine, where no prompt is one Tervin can
 * see, and not one with a character the review draws as an escape. Those are offered, as a layout
 * with no questions offers all of them.
 */
export const starts = (pane: SavedPane): boolean => Boolean(pane.command) && !pane.remote && plain(pane.command);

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

/**
 * What a layout opens in each window: its tabs, and only the panes they hold. The first is the
 * window it is opened from, which is the lowest number that holds a pane.
 */
export function byWindow(config: LaunchConfiguration): [LaunchConfiguration, ...LaunchConfiguration[]] {
  if (config.tabs.every((tab) => !tab.window)) return [config];
  const active = config.tabs[config.activeTabIndex];
  // A pane belongs to the first tab that names it, as in `planRestore`: in two windows it would
  // open, and start its command, twice.
  const known = new Set(config.panes.map((pane) => pane.id));
  const owner = new Map<string, number>();
  for (const tab of config.tabs) {
    const tree = deserialise(tab.tree, (id) => id);
    for (const id of tree ? listPanes(tree) : []) {
      if (known.has(id) && !owner.has(id)) owner.set(id, tab.window ?? 0);
    }
  }
  // Only a window that is left with a pane: another would open on a terminal nobody saved.
  const [first = 0, ...others] = [...new Set(owner.values())].sort((a, b) => a - b);
  const held = (window: number): LaunchConfiguration => {
    const tabs = config.tabs.filter((tab) => (tab.window ?? 0) === window);
    const front = active && tabs.includes(active) ? tabs.indexOf(active) : tabs.findIndex((tab) => tab.front);
    return {
      ...config,
      tabs: tabs.map(({ window: _in, front: _front, ...tab }) => tab),
      panes: config.panes.filter((pane) => owner.get(pane.id) === window),
      activeTabIndex: Math.max(0, front),
    };
  };
  return [held(first), ...others.map(held)];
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
  // The first window is never made by another, and its launch need not wait to hear so.
  if (api.windowLabel() === "main") return null;
  const text = await api.windowOpeningTake();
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
  if (silent.length > 0) throw new Error(t("templates.didNotSayWhatIt", { silent: silent.join(", ") }));
  return [...waiting].sort().map((label) => found.get(label)!).filter((held) => held.tabs.length > 0);
}

/** What saving adds to an arrangement: other windows, and what makes it a template. */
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
      ...others.flatMap((held, i) =>
        held.tabs.map((tab, at) => ({
          ...tab,
          window: i + 1,
          ...(at === held.activeTabIndex ? { front: true as const } : {}),
        })),
      ),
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

/** Why a layout with these cannot be saved, in the reader's own words, so none is saved unreadable. */
export function unsavable(extras: LayoutExtras): string | null {
  if ((extras.others?.length ?? 0) >= MAX_LAYOUT_WINDOWS) {
    return t("templates.aLayoutHoldsAtMost", { mAXLAYOUTWINDOWS: MAX_LAYOUT_WINDOWS });
  }
  const read = templateFields({ questions: extras.questions, opensIn: extras.opensIn });
  return "problem" in read ? t("templates.thisLayoutsSoItWas", { problem: read.problem }) : null;
}

/** What the save form holds. The questions are found when it is saved, in the commands as they are then. */
export interface TemplateDraft {
  opensIn?: TemplateFields["opensIn"];
  /** What a person chose for a place, where that is not what its name says. */
  kinds: Record<string, QuestionKind | "none">;
  everyWindow: boolean;
}

/** What a place asks for until somebody says otherwise. */
export const kindOf = (draft: TemplateDraft, name: string): QuestionKind | "none" =>
  draft.kinds[name] ?? QUESTION_KINDS.find((kind) => kind !== "text" && kind === name.toLowerCase()) ?? "text";

/** The places for an answer that a person has a choice about: not the ones `opensIn` asks itself. */
export async function placesIn(commands: string[], opensIn: TemplateFields["opensIn"]): Promise<string[]> {
  const asking = commands.filter((command) => command.includes("{{"));
  if (asking.length === 0) return [];
  const own = questionsOf({ opensIn }).map((q) => q.name);
  return (await api.templateQuestions(asking)).filter((name) => !own.includes(name));
}

/** The draft as it is saved: its questions, and the other windows as they are now. */
export async function finished(draft: TemplateDraft, commands: string[]): Promise<LayoutExtras> {
  const places = await placesIn(commands, draft.opensIn);
  return {
    opensIn: draft.opensIn,
    questions: places.flatMap((name) => {
      const kind = kindOf(draft, name);
      return kind === "none" ? [] : [{ name, kind }];
    }),
    others: draft.everyWindow ? await otherWindows() : [],
  };
}

/** One shell in a new Git worktree: what the action of that name opens. */
export const WORKTREE_TAB: LaunchConfiguration = {
  version: SESSION_VERSION,
  savedAt: "",
  id: "worktree",
  get name() { return t("templates.worktreeTab"); },
  opensIn: "worktree",
  tabs: [{ title: "Shell", tree: JSON.stringify({ type: "leaf", paneId: "shell" }), activePaneId: "shell" }],
  panes: [{ id: "shell", title: "Shell", cwd: "" }],
  activeTabIndex: 0,
};
