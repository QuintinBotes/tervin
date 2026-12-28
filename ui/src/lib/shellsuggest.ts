/**
 * The shell's own completions, asked for at a pause in typing: the first of them drawn as the
 * inline suggestion (#972), or all of them as the menu under the line (#993).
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
export const NOT_PLAIN = /[\s\x00-\x1f\x7f-\x9f'"\\$`!*?;&|<>(){}[\]#^~]/;

/** Quoting or a substitution: where such a line's last word begins is the shell's to say. */
export const QUOTED = /['"\\$`]/;

/** The word being completed: everything after the last space, as `CompletionMenu` reads it. */
function lastWord(line: string): string {
  return line.slice(line.lastIndexOf(" ") + 1);
}

/**
 * The candidates that can be typed after `line` as they stand, and how many continue its word
 * and cannot: a name the shell would read as more than one plain word is not offered, because a
 * file's name belongs to whoever wrote it.
 */
export function typeable(
  line: string,
  candidates: readonly api.ShellCompletion[],
): { rows: api.ShellCompletion[]; needQuoting: number } {
  const word = lastWord(line);
  const longer = candidates.filter((c) => c.value !== word && c.value.startsWith(word));
  const rows = longer.filter((c) => !NOT_PLAIN.test(c.value));
  return { rows, needQuoting: longer.length - rows.length };
}

interface Asked {
  line: string;
  cwd: string | null;
  /** The prompt the line is at, by identity: an answer is that one's and no other pane's. */
  prompt: object;
  /** In the shell's order; null until it has answered. */
  candidates: readonly api.ShellCompletion[] | null;
  /** Whether the line is still the one at the prompt, read again when the pause is over. */
  wanted: () => boolean;
  ready: () => void;
}

let asked: Asked | null = null;
let pause: ReturnType<typeof setTimeout> | undefined;
let busy = false;

type Question = Pick<Asked, "line" | "cwd" | "prompt" | "wanted" | "ready">;

/**
 * What the shell completes `line` with, or null, having begun to ask for it. `ready` is called
 * when there is an answer to draw.
 */
export function shellCandidates(question: Question): readonly api.ShellCompletion[] | null {
  const { line, prompt } = question;
  const word = lastWord(line);
  if (asked?.prompt === prompt) {
    if (asked.line === line) return asked.candidates;
    // Typing on through a word keeps its answer while anything in it still fits, and asks nothing.
    const sameWord = line.startsWith(asked.line) && !line.slice(asked.line.length).includes(" ");
    if (sameWord && asked.candidates?.some((c) => c.value !== word && c.value.startsWith(word))) {
      return asked.candidates;
    }
  }
  clearTimeout(pause);
  asked = null;
  // Only a word that has been begun: after a blank every candidate fits, and none of them is a
  // completion of anything.
  if (word === "" || QUOTED.test(line)) return null;
  const mine: Asked = { ...question, candidates: null };
  asked = mine;
  pause = setTimeout(() => ask(mine), PAUSE_MS);
  return null;
}

/** The rest of the shell's first completion of `line`, or null, having begun to ask for it. */
export function shellSuggestion(question: Question, ignored: ReadonlySet<string>): string | null {
  const { line } = question;
  const candidates = shellCandidates(question);
  if (candidates === null) return null;
  const head = line.slice(0, line.lastIndexOf(" ") + 1);
  return inlineSuggestion(line, typeable(line, candidates).rows.map((c) => head + c.value), ignored);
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
  void api
    .shellComplete(mine.line, mine.cwd, true)
    .then(
      ({ candidates }) => candidates,
      () => [],
    )
    .then((candidates) => {
      busy = false;
      mine.candidates = candidates;
      if (asked === mine) mine.ready();
      else if (asked?.candidates === null) {
        clearTimeout(pause);
        const next = asked;
        pause = setTimeout(() => ask(next), PAUSE_MS);
      }
    });
}
