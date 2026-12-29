/**
 * Covering keys, tokens and passwords on screen (#981): the setting, a person's own patterns,
 * what a label says in a covered value's place, and the question before one is copied.
 *
 * It covers what is drawn and nothing else. The program printed the value, the store holds it,
 * and `ctl`, a trigger and an agent it was attached for read it as before.
 *
 * Tervin's shapes are read at once. A person's pattern can take longer than anyone will wait,
 * so it runs in a thread that is ended at `PATTERN_MS`, and its answer comes later. Until then
 * the terminal draws the line and everything else holds it covered: a grid that hid each new
 * line until it had been read would flicker under any output.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { writeClipboard } from "./clipboard";
import { filled, findSecrets, type SecretSpan, type Span } from "./secrets";
import { noteClipboardText, useWorkspace } from "./store";
import { t } from "./strings";

/** How long one pattern may take over one batch, its thread's start included: `filterlines`' own. */
const PATTERN_MS = 2_000;

/** A pressed value is drawn this long: enough to read or type a token, short enough to walk away from. */
export const SHOWN_MS = 10_000;

/** Lines asked about in one go, so that a long copy is many short questions and not one that is ended. */
const BATCH = 2_000;

/** Lines whose answer is kept. More than a window draws at once, or drawing would never settle. */
const KNOWN = 100_000;

/** Why a pattern of the person's is not being looked for. */
export type PatternTrouble = "invalid" | "stopped" | "unavailable";

export const covering = (): boolean => useWorkspace.getState().appearance.hideSecrets;

// ------------------------------------------------------------------ a person's own patterns

let listed: readonly string[] = [];
let trouble = new Map<string, PatternTrouble>();
let known = new Map<string, Span[]>();
/** The texts to ask about, and who waits for which of them. */
const wanted = new Set<string>();
let waiters: { left: string[]; resolve: () => void }[] = [];
let asking = false;
let worker: Worker | null = null;
/** Settles the question the thread is on, with null where nobody wants the answer now. */
let settleNow: ((answer: null) => void) | null = null;
const listeners = new Set<() => void>();

const changed = () => {
  for (const listener of [...listeners]) listener();
};

/**
 * Told of every answer and every change of the setting. For the grids: they are read each frame,
 * so while output streams this is too, and a component waits for its own lines instead.
 */
export function onCoverChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function endWorker(): void {
  worker?.terminate();
  worker = null;
  settleNow?.(null);
}

/** The person's patterns that are looked for, after taking a change to the list. */
function live(): string[] {
  const { hideSecrets, hideSecretPatterns } = useWorkspace.getState().appearance;
  if (!hideSecrets) return [];
  if (hideSecretPatterns !== listed) {
    listed = hideSecretPatterns;
    known = new Map();
    trouble = new Map();
    for (const source of listed) {
      try {
        new RegExp(source, "g");
      } catch {
        trouble.set(source, "invalid");
      }
    }
  }
  return listed.filter((source) => source !== "" && !trouble.has(source));
}

useWorkspace.subscribe((now, before) => {
  const [a, b] = [now.appearance, before.appearance];
  if (a.hideSecrets === b.hideSecrets && a.hideSecretPatterns === b.hideSecretPatterns) return;
  endWorker();
  changed();
});

export function patternTrouble(source: string): PatternTrouble | null {
  live();
  return trouble.get(source) ?? null;
}

function setAside(source: string, why: PatternTrouble): void {
  trouble.set(source, why);
  useWorkspace.getState().pushNotice(t(`cover.pattern.${why}`, { pattern: source }));
}

/** One pattern over some lines, or why there is no answer. */
function run(source: string, texts: string[]): Promise<Span[][] | PatternTrouble | null> {
  return new Promise((resolve) => {
    try {
      worker ??= new Worker(new URL("./coverworker.ts", import.meta.url), { type: "module" });
    } catch {
      return resolve("unavailable");
    }
    const thread = worker;
    const settle = (answer: Span[][] | PatternTrouble | null) => {
      clearTimeout(timer);
      settleNow = null;
      // One inside a match reads no message, so its thread goes with it.
      if (typeof answer === "string" && worker === thread) endWorker();
      resolve(answer);
    };
    settleNow = settle;
    const timer = setTimeout(() => settle("stopped"), PATTERN_MS);
    thread.onmessage = ({ data }: MessageEvent<Span[][]>) => settle(data);
    thread.onerror = () => settle("unavailable");
    thread.postMessage({ source, texts });
  });
}

async function ask(): Promise<void> {
  // After this turn, so that a screen of lines is one question.
  await Promise.resolve();
  try {
    while (wanted.size > 0) {
      if (!covering()) {
        wanted.clear();
        break;
      }
      const batch = [...wanted].slice(0, BATCH);
      const found: Span[][] = batch.map(() => []);
      let whole = true;
      for (const source of live()) {
        const answer = await run(source, batch);
        // The setting changed under the question: what was found is not the whole answer.
        if (answer === null) {
          whole = false;
          break;
        }
        if (typeof answer === "string") setAside(source, answer);
        else answer.forEach((spans, i) => found[i]!.push(...spans));
      }
      if (!whole) continue;
      batch.forEach((text, i) => {
        wanted.delete(text);
        known.set(text, found[i]!);
      });
      for (const text of known.keys()) {
        if (known.size <= KNOWN) break;
        known.delete(text);
      }
      const answered = new Set(batch);
      waiters = waiters.filter((waiter) => {
        waiter.left = waiter.left.filter((text) => !answered.has(text));
        if (waiter.left.length === 0) waiter.resolve();
        return waiter.left.length > 0;
      });
      changed();
    }
  } finally {
    // Here and not once this promise settles: a line asked about in between would wait for good.
    asking = false;
  }
  for (const { resolve } of waiters.splice(0)) resolve();
}

/** Have the lines read. Resolves when these have been, or when covering is switched off. */
function read(texts: readonly string[]): Promise<void> {
  if (texts.length === 0) return Promise.resolve();
  for (const text of texts) wanted.add(text);
  const done = new Promise<void>((resolve) => waiters.push({ left: [...texts], resolve }));
  if (!asking) {
    asking = true;
    void ask();
  }
  return done;
}

// ---------------------------------------------------------------------------- finding

export interface Covered {
  spans: SecretSpan[][];
  /** Lines, joined, that a person's patterns have not been run over yet. */
  unread: string[];
}

/** Where the covered values are in some lines. Asks about the unread ones when `asks`. */
export function coveredIn(lines: readonly string[], joined?: (i: number) => boolean, asks = true): Covered {
  if (!covering()) return { spans: lines.map(() => []), unread: [] };
  if (live().length === 0) return { spans: findSecrets(lines, joined), unread: [] };
  const unread: string[] = [];
  const spans = findSecrets(lines, joined, (text) => {
    // A screen's rows are read to their edge, and a card's are not: one answer for both.
    const key = text.trimEnd();
    const answer = key === "" ? [] : known.get(key);
    if (!answer) unread.push(key);
    return answer ?? [];
  });
  if (asks && unread.length > 0) void read(unread);
  return { spans, unread };
}

/** Counts up when the lines a component is waiting for have been read, and with the setting. */
function useAnswers(): [readonly unknown[], (unread: readonly string[]) => () => void] {
  const on = useWorkspace((s) => s.appearance.hideSecrets);
  const patterns = useWorkspace((s) => s.appearance.hideSecretPatterns);
  const [tick, setTick] = useState(0);
  const wait = useCallback((unread: readonly string[]) => {
    let here = true;
    if (unread.length > 0) void read(unread).then(() => here && setTick((n) => n + 1));
    return () => {
      here = false;
    };
  }, []);
  return [[on, patterns, tick], wait];
}

/**
 * {@link coveredIn} for a component. A line not read yet is covered whole.
 *
 * `lines` has to be the same array while it holds the same lines, and `joined` the same function.
 */
export function useCovered(lines: readonly string[], joined?: (i: number) => boolean): SecretSpan[][] {
  const [now, wait] = useAnswers();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `now` is what makes it read again.
  const found = useMemo(() => coveredIn(lines, joined, false), [lines, joined, ...now]);
  useEffect(() => wait(found.unread), [found, wait]);
  return useMemo(() => {
    const { spans, unread } = found;
    if (unread.length === 0) return spans;
    const waits = new Set(unread);
    // By line and not by joined text: a line in a run that waits is itself not known.
    return spans.map((held, i) => {
      const whole = lines[i]!;
      const alone = !joined?.(i) && !(i + 1 < lines.length && joined?.(i + 1));
      return whole.trim() === "" || (alone && !waits.has(whole.trimEnd())) ? held : [{ start: 0, end: whole.length, id: -i - 1 }];
    });
  }, [found, lines, joined]);
}

// ------------------------------------------------------------------------ in a label

/**
 * One line from the middle of a private key, as a search finds it: its first line is not there to
 * say so. The lines are 64 or 70 characters. The last is shorter, and on its own reads as a word.
 */
const KEY_LINE = /^\s*[A-Za-z0-9+/=]{60,}\s*$/;

/** Text with `[covered]` in each covered value's place, for a label, a title or a name. */
export function masked(text: string, waits?: Set<string>): string {
  if (text === "" || !covering()) return text;
  if (KEY_LINE.test(text)) return t("cover.word");
  const lines = text.split("\n");
  const { spans, unread } = coveredIn(lines, undefined, waits === undefined);
  if (unread.length > 0) {
    for (const line of unread) waits?.add(line);
    return t("cover.word");
  }
  let last = 0;
  return lines
    .map((line, i) =>
      filled(line, spans[i]!, () => t("cover.word")),
    )
    .filter((_, i) => {
      // A key of thirty lines is one value and says so once.
      const id = spans[i]!.length === 1 && spans[i]![0]!.end - spans[i]![0]!.start === lines[i]!.length ? spans[i]![0]!.id : 0;
      const again = id !== 0 && id === last;
      last = id;
      return !again;
    })
    .join("\n");
}

/** {@link masked}, and the component draws again when what is covered changes. */
export function useMasked(): (text: string) => string {
  const [now, wait] = useAnswers();
  const waits = useRef(new Set<string>());
  // After every render, since any of them can have met a line that has not been read.
  useEffect(() => {
    const unread = [...waits.current];
    waits.current.clear();
    return wait(unread);
  });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new function is what redraws.
  return useCallback((text: string) => masked(text, waits.current), now);
}

/** Whether a pressed value is drawn, and the press. It is covered again after {@link SHOWN_MS}. */
export function useShown(): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(false), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [shown]);
  return [shown, () => setShown(true)];
}

// -------------------------------------------------------------------------- copying

/**
 * Whether a copy has to be looked at before it is made: it holds a covered value, or a line a
 * person's pattern has not been run over. False lets the platform's own copy go on at once.
 */
export function holdsCopy(text: string, covered = false): boolean {
  if (!covering() || text === "") return false;
  if (covered) return true;
  const { spans, unread } = coveredIn(text.split("\n"));
  return unread.length > 0 || spans.some((line) => line.length > 0);
}

function permission(): Promise<boolean> {
  const state = useWorkspace.getState();
  state.pendingCopy?.(false);
  return new Promise((resolve) => {
    state.setPendingCopy((yes) => {
      useWorkspace.getState().setPendingCopy(null);
      resolve(yes);
    });
  });
}

/**
 * Whether text may leave the window: yes at once where it holds no covered value, or the person's
 * answer. `covered` is for text known to hold one that it alone would not show, such as half of a token.
 */
export async function mayCopy(text: string, covered = false): Promise<boolean> {
  if (!holdsCopy(text, covered)) return true;
  const lines = text.split("\n");
  const look = () => coveredIn(lines, undefined, false);
  let { spans, unread } = look();
  if (!covered && unread.length > 0 && !spans.some((line) => line.length > 0)) {
    await read(unread);
    ({ spans, unread } = look());
  }
  // More lines than are kept: what could not be looked up is asked about.
  const ask = covered || unread.length > 0 || spans.some((line) => line.length > 0);
  return !ask || permission();
}

/**
 * Copy text out of Tervin, asking first where {@link mayCopy} does.
 *
 * True and false are {@link writeClipboard}'s; undefined is the person's no, about which there
 * is nothing to say. Nothing is awaited where nothing has to be asked: the clipboard is written
 * inside the gesture or not at all.
 */
export async function copyText(text: string, covered = false): Promise<boolean | undefined> {
  // Not awaited where nothing is asked, so that the write stays inside the gesture.
  if (holdsCopy(text, covered) && !(await mayCopy(text, covered))) return undefined;
  noteClipboardText(text);
  return writeClipboard(text);
}
