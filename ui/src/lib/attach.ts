/**
 * What a person can put into a prompt from its menus: the agent's own slash commands, and a
 * finished command, a past conversation, a commit or a workflow behind `@` (#987).
 *
 * An attachment made here is its own text, whole: the composer shows it and its size, and the
 * host sends those bytes with nothing put around them (`Attachment::Text`).
 */

import * as api from "./api";
import { plainText } from "./plaintext";
import { useWorkspace } from "./store";
import { t } from "./strings";

/**
 * The most text one attachment carries, in bytes: about eight thousand tokens, which is a long
 * test run's end and still a small part of what a model holds. What is cut is said in the text.
 */
export const MAX_ATTACHED = 32 * 1024;

/** Text the person picked. `name` is for the window; the host reads `label` and `text`. */
export interface PickedText extends Record<string, unknown> {
  kind: "text";
  /** What the Thread's timeline records. Never a conversation's title, which is a prompt's words. */
  label: string;
  name: string;
  text: string;
}

/** Something behind `@` that is not a file or a Thread to address, read only when it is picked. */
export interface AtRow {
  key: string;
  kind: string;
  name: string;
  detail: string;
  read: () => Promise<PickedText>;
}

export const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** At most `max` bytes of `text`, from the end a reader needs, on a whole character. */
export function bounded(text: string, max: number, keep: "start" | "end"): { text: string; of: number | null } {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= max) return { text, of: null };
  const continues = (at: number) => (bytes[at]! & 0xc0) === 0x80;
  let at = keep === "start" ? max : bytes.length - max;
  while (at < bytes.length && continues(at)) at += keep === "start" ? -1 : 1;
  const kept = keep === "start" ? bytes.subarray(0, at) : bytes.subarray(at);
  return { text: new TextDecoder().decode(kept), of: bytes.length };
}

/** Untrusted text as it reads: hidden characters written out, an emoji left an emoji. */
function shown(text: string): string {
  return plainText(text.replace(/\r\n/g, "\n")).replace(/(\p{Extended_Pictographic})<U\+FE0F>/gu, "$1\uFE0F");
}

const oneLine = (text: string): string => shown(text).replace(/\s+/g, " ").trim();

/** `body` in a fence longer than any run of backticks in it, so it cannot end its own. */
function fenced(body: string): string {
  const longest = Math.max(2, ...[...body.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${body}\n${fence}`;
}

/**
 * `lead`, then `head` whole and as much of `body` as the bound leaves, fenced, and a sentence
 * where some of it was left behind.
 */
function compose(lead: string, head: string, body: string, keep: "start" | "end"): string {
  for (let room = MAX_ATTACHED; ; room = Math.floor(room * 0.9)) {
    const cut = bounded(body, room, keep);
    const said =
      cut.of === null
        ? ""
        : `\nCut by Tervin: this is the ${keep === "start" ? "first" : "last"} ${byteLength(cut.text)} of ${cut.of} bytes.`;
    const text = `${lead}\n${fenced(head + cut.text)}${said}`;
    // The fence grows with the backticks inside it, so only the finished text can be measured.
    if (byteLength(text) <= MAX_ATTACHED || room === 0) return text;
  }
}

/** How a finished command ended, as recorded; no code is invented for one that has none. */
function ended(block: api.BlockSummary): string {
  return block.exit_code === null ? block.status : `exit ${block.exit_code}`;
}

/* ------------------------------------------------------ commands seen starting */

/** Blocks this window saw start, in a pane that was not reading a password at the time. */
const seenStarting = new Set<string>();

/**
 * Remember which commands may be offered: what was typed at a password question may be one, and
 * only a start seen here says it was not. Memory only, so a command from before is not offered.
 */
export function watchStarts(): () => void {
  const listening = api.on<api.BlockSummary>("block://started", (block) => {
    // An agent's own command has no keyboard, so nobody typed at it.
    const agents = block.pane_id.startsWith("thread:");
    // Another window's pane is not one whose questions this window hears of.
    const pane = Object.values(useWorkspace.getState().panes).find((one) => one.backendId === block.pane_id);
    if (agents || (pane && !pane.secureInput)) seenStarting.add(block.id);
  });
  return () => void listening.then((stop) => stop()).catch(() => {});
}

/* --------------------------------------------------------------- the four sources */

/** A finished command and its recorded output, as the text that is sent. */
export async function readCommand(block: api.BlockSummary): Promise<PickedText> {
  const output = shown(await api.blockOutput(block.id)).replace(/\n+$/, "");
  const command = bounded(shown(block.command), MAX_ATTACHED / 4, "start");
  const name = bounded(oneLine(command.text), 200, "start").text;
  const line = `$ ${command.text}${command.of === null ? "" : `\n(the command is cut by Tervin: ${command.of} bytes)`}\n`;
  return {
    kind: "text",
    label: `command: ${name}`,
    name,
    text: compose(
      `A command Tervin recorded, and its output (${ended(block)}):${block.output_truncated ? "\nTervin recorded only part of this output." : ""}`,
      line,
      output || "(Tervin recorded no output)",
      "end",
    ),
  };
}

/** Leave a Thread that has no prompt box to show something in: one in a pane, or one on a server. */
export function toAPromptBox(): void {
  const s = useWorkspace.getState();
  const thread = s.activeThreadId === null ? undefined : s.threads[s.activeThreadId];
  if (thread?.paneId || thread?.runtimeId === "scf") s.setActiveThread(null);
}

/** Stage something for the next prompt and show it there. The person sends it, or removes it. */
export function handOver(attachment: Record<string, unknown>): void {
  toAPromptBox();
  const s = useWorkspace.getState();
  s.stageAttachment(attachment);
  s.setSurface("agents");
}

/** What one staged attachment is, in the words its chip carries in both composers. */
export function describeAttachment(attachment: Record<string, unknown>): string {
  const kind = String(attachment.kind ?? "context");
  if (kind === "file" || kind === "diff") return String(attachment.path ?? kind);
  if (kind === "selection") return t("thread.attachment.selection", { n: String(attachment.text ?? "").length });
  if (kind === "text") return String(attachment.name);
  if (kind === "block") return t("thread.attachment.block", { command: String(attachment.command ?? "") });
  if (kind === "image")
    return t("thread.attachment.image", { kind: attachment.media_type === "image/png" ? "PNG" : "JPEG" });
  return kind;
}

/** The text an attachment is sent as, where the composer holds all of it: `Attachment::to_prompt_text`. */
export function sentText(attachment: Record<string, unknown>): string | null {
  if (attachment.kind === "text") return String(attachment.text);
  if (attachment.kind === "selection") return `Selected terminal output:\n\`\`\`\n${String(attachment.text)}\n\`\`\``;
  return null;
}

/**
 * Finished commands whose line holds `query`, newest first, and whether some were held back
 * because this window cannot say how they were typed.
 */
export async function commandRows(query: string, most: number): Promise<{ rows: AtRow[]; older: boolean }> {
  const blocks = await api.blocksQuery({
    command_contains: query || null,
    statuses: ["succeeded", "failed", "interrupted", "unknown"],
    // More than are drawn: the ones left out below can be newer than those offered.
    limit: 100,
  });
  const rows: AtRow[] = blocks
    .filter((block) => seenStarting.has(block.id) && block.command.trim() !== "")
    .slice(0, most)
    .map((block): AtRow => ({
      key: `block:${block.id}`,
      kind: "Command",
      name: oneLine(block.command),
      detail: ended(block),
      read: () => readCommand(block),
    }));
  return { rows, older: blocks.some((block) => !seenStarting.has(block.id)) };
}

/** Recorded conversations but the one the prompt goes to, most recently touched first. */
export async function conversationRows(current: string | null): Promise<AtRow[]> {
  const threads = await api.threadsRecent(200);
  return threads
    .filter((thread) => thread.id !== current)
    .map((thread) => {
      const name = oneLine(thread.task_title) || thread.id;
      return {
        key: `thread:${thread.id}`,
        kind: "Conversation",
        name,
        detail: oneLine(thread.agent.display_name),
        read: async () => {
          const { markdown } = await api.threadExport(thread.id, null);
          // The host's own words about what is left out end at the rule; the record follows it.
          const [head = "", ...rest] = (markdown ?? "").split("\n---\n");
          return {
            kind: "text",
            label: "conversation",
            name,
            text: compose(`${bounded(head.trim(), MAX_ATTACHED / 4, "start").text}\n`, "", rest.join("\n---\n").trim(), "end"),
          };
        },
      };
    });
}

/** One file's diff, as `git diff` writes it. */
function patch(file: api.FileDiff): string {
  const sign = { context: " ", added: "+", removed: "-", no_newline: "" } as const;
  const hunks = file.hunks.flatMap((hunk) => [
    `@@ -${hunk.old_start},${hunk.old_lines} +${hunk.new_start},${hunk.new_lines} @@${hunk.section ? ` ${hunk.section}` : ""}`,
    ...hunk.lines.map((line) => sign[line.kind] + (line.kind === "no_newline" ? "\\ No newline at end of file" : line.content)),
  ]);
  return [...(file.raw_header.length > 0 ? file.raw_header : [file.path]), ...hunks].join("\n");
}

/** The commits behind the project and its live Tasks. */
export async function commitRows(): Promise<AtRow[]> {
  const { rows } = await api.gitGraph();
  return rows.map((commit) => {
    const short = commit.sha.slice(0, 8);
    const subject = oneLine(commit.subject);
    return {
      key: `commit:${commit.sha}`,
      kind: "Commit",
      name: `${short} ${subject}`,
      detail: oneLine(commit.author),
      read: async () => {
        const parent = commit.parents[0];
        const files = parent ? await api.gitDiff({ range: { base: parent, candidate: commit.sha } }) : [];
        const what = !parent
          ? "It has no parent, so its changes were not read."
          : `What it changed${commit.parents.length > 1 ? ", against its first parent" : ""}:`;
        return {
          kind: "text",
          label: `commit ${short}`,
          name: `${short} ${subject}`,
          text: compose(
            "A commit. Only the first line of its message is here.",
            "",
            `commit ${commit.sha}\nAuthor: ${oneLine(commit.author)}\nDate: ${commit.date}\n\n${subject}\n\n${what}\n${shown(files.map(patch).join("\n"))}`,
            "start",
          ),
        };
      },
    };
  });
}

/** The project's and the installed extensions' workflows, as written: holes are not filled. */
export async function workflowRows(): Promise<AtRow[]> {
  const { workflows } = await api.workflows();
  return workflows.map((workflow) => {
    const name = oneLine(workflow.name);
    return {
      key: `workflow:${workflow.extension ?? ""}:${workflow.path}`,
      kind: "Workflow",
      name,
      detail: workflow.extension ? `from ${oneLine(workflow.extension)}` : "",
      read: async () => ({
        kind: "text",
        label: `workflow: ${name}`,
        name,
        text: compose(
          "A workflow, as its file writes it. Nothing was run.",
          "",
          [
            name,
            ...(workflow.description ? [shown(workflow.description)] : []),
            ...workflow.steps.map((step) => `\n${step.name ? `# ${oneLine(step.name)}\n` : ""}${shown(step.command)}`),
          ].join("\n"),
          "start",
        ),
      }),
    };
  });
}

/* ------------------------------------------------------------------ slash commands */

/** The word after a `/` that opens the prompt, while the caret is still in it. */
export function slashQuery(value: string, cursor: number): string | null {
  return /^\/(\S*)$/.exec(value.slice(0, cursor))?.[1] ?? null;
}

/**
 * The commands the agent reported that match, those starting with the word first, and how many
 * were reported under a name that hides something and so cannot be offered as it reads.
 */
export function slashMatches(reported: readonly string[], query: string): { names: string[]; unfit: number } {
  const all = [...new Set(reported.map((name) => name.replace(/^\//, "")))];
  const fit = all.filter((name) => name !== "" && name.length <= 100 && !/\s/.test(name) && plainText(name) === name);
  const typed = query.toLowerCase();
  const matching = fit.filter((name) => name.toLowerCase().includes(typed));
  const starts = (name: string) => name.toLowerCase().startsWith(typed);
  return {
    // A name already typed whole is not a completion, and a menu over it would take Return.
    names: matching.length === 1 && matching[0] === query
      ? []
      : [...matching.filter(starts), ...matching.filter((name) => !starts(name))],
    unfit: all.length - fit.length,
  };
}
