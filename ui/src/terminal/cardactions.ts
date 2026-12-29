/**
 * What a finished command's card can do (#969): the entries of its menu, and the acts behind
 * them and behind the bar over several selected commands.
 *
 * The menu is a list, so another feature adds its entry in {@link cardMenuItems}. Nothing here
 * sends a Return: a command goes back to the prompt through the pane's own `writeToPane`.
 */

import { save as chooseDestination } from "@tauri-apps/plugin-dialog";
import * as api from "../lib/api";
import { handOver, readCommand } from "../lib/attach";
import { copyText, covering, masked, mayCopy } from "../lib/cover";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import type { RowMenuItem } from "../design/tervin/RowMenu";
import { commandRunning, noteBookmark } from "./history";

const say = (text: string) => useWorkspace.getState().pushNotice(text);

export type CopyPart = "command" | "output" | "both";

/** Copy one or several commands, oldest first, each output read whole from the store. */
export async function copyBlocks(blocks: readonly api.BlockSummary[], part: CopyPart): Promise<void> {
  const parts: string[] = [];
  for (const block of blocks) {
    if (part === "command") {
      parts.push(block.command);
      continue;
    }
    try {
      const output = await api.blockOutput(block.id);
      parts.push(part === "both" ? `$ ${block.command}\n${output}` : output);
    } catch (e) {
      return say(t("card.copyFailed", { command: block.command, detail: describeError(e) }));
    }
  }
  const text = parts.length === 1 ? parts[0]! : parts.map((p) => p.replace(/\n$/, "")).join("\n");
  if (text === "") return say(t("card.copyEmpty"));
  const wrote = await copyText(text);
  if (wrote === undefined) return;
  if (!wrote) return say(t("card.copyRefused"));
  const n = blocks.length;
  if (part === "command") say(t("card.copiedCommands", { n }));
  else if (part === "both") say(t("card.copiedBoth", { n }));
  else say(n === 1 ? t("card.copied", { command: blocks[0]!.command }) : t("card.copiedOutputs", { n }));
}

/** Copy what is selected, having asked where a covered value is in it, and say so only on refusal. */
export async function copySelection(text: string, covered: boolean): Promise<void> {
  if ((await copyText(text, covered)) === false) say(t("card.copyRefused"));
}

/** Set or remove a bookmark, and have every card and list that draws the Block say so. */
export async function setBookmark(blockId: string, bookmarked: boolean): Promise<void> {
  try {
    await api.blockSetBookmark(blockId, bookmarked);
  } catch (e) {
    return say(describeError(e));
  }
  noteBookmark(blockId, bookmarked);
  await useWorkspace.getState().refreshBlocks();
}

/** Write the command and its whole output to a file the person names. */
async function saveBlock(block: api.BlockSummary): Promise<void> {
  // Sixty characters names a command in a file list and is far inside any filesystem's limit.
  const name = masked(block.command).replace(/[^\w.]+/g, "-").slice(0, 60).replace(/^[-.]+|[-.]+$/g, "") || "command";
  try {
    const destination = await chooseDestination({ defaultPath: `${name}.txt` });
    // Null is the dialog dismissed, which is not an error and gets no message.
    if (typeof destination !== "string") return;
    // Read here only to ask about it; the host writes the file from the store.
    if (covering() && !(await mayCopy(`${block.command}\n${await api.blockOutput(block.id)}`))) return;
    const { bytes, path } = await api.blockExport(block.id, destination);
    say(t("card.saved", { bytes: bytes.toLocaleString(), path }));
  } catch (e) {
    say(describeError(e));
  }
}

/** Stage the command and its output for a prompt, where all of it is shown before it is sent. */
async function attachBlock(block: api.BlockSummary): Promise<void> {
  try {
    handOver(await readCommand(block));
  } catch (e) {
    say(describeError(e));
  }
}

/**
 * Words that begin a command and that `sudo` cannot start, or would start as another program: what
 * zsh 5.9 and bash 3.2 list as their builtins and keywords (`${(k)builtins} ${(k)reswords}`,
 * `compgen -bk`) but `kill`, fish's own, and the ways of already being someone else.
 */
const NOT_FOR_SUDO = new Set(
  (
    ". : alias autoload bg bind bindkey break builtin bye caller case cd chdir command compdef compadd comparguments " +
    "compcall compctl compdescribe compfiles compgen compgroups complete compquote compset comptags comptry " +
    "compvalues continue coproc declare dirs disable disown do done echo echotc echoti elif else emulate enable end " +
    "esac eval exec exit export false fc fg fi float for foreach function functions getln getopts hash help history " +
    "if in integer jobs let limit local log logout mapfile nocorrect noglob popd print printf private pushd pushln " +
    "pwd r read readarray readonly rehash repeat return sched select set setopt shift shopt source suspend test then " +
    "time times trap true ttyctl type typeset ulimit umask unalias unfunction unhash unlimit unset unsetopt until " +
    "vared wait whence where which while zcompile zformat zle zmodload zparseopts zregexparse zstyle " +
    "abbr and begin not or string switch doas su sudo"
  ).split(" "),
);

/**
 * The command with `sudo` in front, or null where that would not run the same thing as root.
 *
 * In `a | b`, `a && b` or `a > file`, `sudo` reaches the first program only, and in `X=1 a` it
 * drops the variable. So text holding any character that could join or redirect is refused,
 * quoted or not: that is a test on characters and no second parser. What a word *is* comes from
 * the host's own reading (`command_inspect`), which knows the person's aliases and functions
 * as they were when Tervin last read them: one defined since, in this pane, it cannot know.
 */
export async function sudoLine(command: string, cwd: string): Promise<string | null> {
  const line = command.trim();
  const first = line.split(" ", 1)[0]!;
  if (/[|&;<>()`\x00-\x1f\x7f-\x9f]/.test(line)) return null;
  if (!/^[\w./+~][\w./+~-]*$/.test(first) || NOT_FOR_SUDO.has(first)) return null;
  // The one builtin wanted as root. `%1` is a job of this shell's, which root's `kill` has not got.
  if (first === "kill" && line.includes("%")) return null;
  const read = await api.commandInspect(line, cwd).catch(() => null);
  const only = read?.commands.length === 1 ? read.commands[0]! : null;
  if (!read || !only || only.unparsed || only.env.length > 0 || read.expansion || read.caveats.length > 0) return null;
  // The host's sentence is the only place the answer says so (`inspect_line` in `commands.rs`).
  if (only.risk.reasons.some((r) => r.includes("is a shell function"))) return null;
  return `sudo ${line}`;
}

export interface CardMenuContext {
  paneId: string;
  block: api.BlockSummary;
  /** Type a line at this pane's prompt, with no Return. */
  insert: (line: string) => void;
  /** This window may open a save dialog; the quick window may not. */
  canSave: boolean;
  selected: boolean;
  onSelect: () => void;
  /** Open the bar on the card: `only` hides the lines that do not match (#970). */
  onFilter: (only: boolean) => void;
  /** {@link sudoLine}'s answer, or null while it is asked. */
  sudo: string | null;
}

/** The entries of a finished command's menu. */
export function cardMenuItems({ paneId, block, insert, canSave, selected, onSelect, onFilter, sudo }: CardMenuContext): RowMenuItem[] {
  const put = (line: string) => () => {
    // Typed while a program runs, the line would be that program's input.
    if (commandRunning(paneId)) say(t("card.put.running"));
    else insert(line);
  };
  return [
    { label: t("card.menu.copyCommand"), onSelect: () => void copyBlocks([block], "command") },
    { label: t("card.copy"), onSelect: () => void copyBlocks([block], "output") },
    { label: t("card.menu.copyBoth"), onSelect: () => void copyBlocks([block], "both") },
    {
      label: t(block.bookmarked ? "card.menu.unbookmark" : "card.menu.bookmark"),
      onSelect: () => void setBookmark(block.id, !block.bookmarked),
    },
    { label: t("card.menu.find"), onSelect: () => onFilter(false) },
    { label: t("card.menu.filter"), onSelect: () => onFilter(true) },
    { label: t(selected ? "card.menu.deselect" : "card.menu.select"), onSelect },
    // Nor has the quick window an agent's composer to show it in.
    ...(canSave
      ? [
          { label: t("card.menu.save"), onSelect: () => void saveBlock(block) },
          { label: t("card.menu.agent"), onSelect: () => void attachBlock(block) },
        ]
      : []),
    { label: t("card.menu.put"), onSelect: put(block.command) },
    // Last, because it arrives a moment after the menu opens and must not move another entry.
    ...(sudo ? [{ label: t("card.menu.putSudo"), onSelect: put(sudo) }] : []),
  ];
}
