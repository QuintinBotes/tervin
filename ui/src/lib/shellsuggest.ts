/**
 * An inline suggestion from the shell's own completions, for a line no recorded command
 * extends (#972).
 *
 * The same question ⌘E asks (`api.shellComplete`), and nobody pressed a key to ask it, so it
 * waits for a pause, one question is out at a time, and an answer to a line that has since
 * changed is dropped. The pane decides whether it may be asked at all: never on another machine.
 * The host starts the shell where it can reach no network, since completing `scp build:/` is
 * otherwise zsh connecting to `build`.
 */

import * as api from "./api";
import { inlineSuggestion } from "./suggest";

/**
 * How long the line has to stand still. Longer than the gap between two keys of somebody
 * typing, about 200 ms at 60 words a minute, so a word being typed asks nothing.
 */
const PAUSE_MS = 300;

/** What a shell reads as something other than itself, and any blank or control character. */
const NOT_PLAIN = /[\s\x00-\x1f\x7f-\x9f'"\\$`!*?;&|<>(){}[\]#^~]/;

interface Asked {
  line: string;
  cwd: string | null;
  /** The prompt the line is at, by identity: an answer is that one's and no other pane's. */
  prompt: object;
  /** The candidates as whole lines, in the shell's order; null until it has answered. */
  lines: string[] | null;
  /** Whether the line is still the one at the prompt, read again when the pause is over. */
  wanted: () => boolean;
  ready: () => void;
}

let asked: Asked | null = null;
let pause: ReturnType<typeof setTimeout> | undefined;
let busy = false;

/**
 * The rest of the shell's first completion of `line`, or null, having begun to ask for it.
 * `ready` is called when there is one to draw.
 */
export function shellSuggestion(
  question: Pick<Asked, "line" | "cwd" | "prompt" | "wanted" | "ready">,
  ignored: ReadonlySet<string>,
): string | null {
  const { line, prompt } = question;
  if (asked?.prompt === prompt) {
    // Typing on through a suggestion keeps it, and asks nothing.
    const rest = line.startsWith(asked.line) ? inlineSuggestion(line, asked.lines ?? [], ignored) : null;
    if (rest !== null || asked.line === line) return rest;
  }
  clearTimeout(pause);
  asked = null;
  // Only a word that has been begun: after a blank every candidate fits, and the first of
  // them is not a completion of anything. A line with quoting or a substitution in it is
  // left alone, because where its last word begins is the shell's to say.
  const word = line.slice(line.lastIndexOf(" ") + 1);
  if (word === "" || /['"\\$`]/.test(line)) return null;
  const mine: Asked = { ...question, lines: null };
  asked = mine;
  pause = setTimeout(() => ask(mine), PAUSE_MS);
  return null;
}

function ask(mine: Asked): void {
  if (asked !== mine) return;
  if (!mine.wanted()) {
    // Forgotten rather than left unanswered, so the same line typed later is asked about.
    asked = null;
    return;
  }
  // A shell is still answering an older line. Its own end asks this one.
  if (busy) return;
  busy = true;
  const head = mine.line.slice(0, mine.line.lastIndexOf(" ") + 1);
  void api
    .shellComplete(mine.line, mine.cwd, true)
    .then(
      // A file name is whoever's wrote it, and is typed as the shell will read it: one that
      // would need quoting is not offered.
      ({ candidates }) => candidates.map((c) => c.value).filter((v) => !NOT_PLAIN.test(v)),
      () => [],
    )
    .then((words) => {
      busy = false;
      mine.lines = words.map((w) => head + w);
      if (asked === mine) mine.ready();
      else if (asked?.lines === null) {
        clearTimeout(pause);
        const next = asked;
        pause = setTimeout(() => ask(next), PAUSE_MS);
      }
    });
}
