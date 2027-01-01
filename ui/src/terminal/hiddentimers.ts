/**
 * Keeps a pane's output moving while nobody can see its window (#1073).
 *
 * xterm parses in slices of 12 ms with a `setTimeout` of no delay between them. WebKit calls a page
 * hidden once its window is covered or the Mac is locked, and holds a hidden page's timers back for
 * seconds at a time. The page still answers the host, so the host has the program wait on a pane
 * that hardly moves: 200 MB printed behind a locked screen stood still for over four minutes
 * (2027-01-01). A message is not held back, so while the page is hidden a timer of no delay is one.
 */

/** Ids of its own, below zero, where no browser's are. */
let last = 0;
const due = new Map<number, () => void>();

export function keepZeroTimersPrompt(target: Window & typeof globalThis = window): void {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = ({ data }: MessageEvent<number>) => {
    const run = due.get(data);
    due.delete(data);
    run?.();
  };
  const set = target.setTimeout;
  const clear = target.clearTimeout;
  target.setTimeout = ((handler: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    if (delay || !target.document.hidden || typeof handler !== "function") {
      return set.call(target, handler, delay, ...args);
    }
    const id = --last;
    due.set(id, () => handler(...args));
    port2.postMessage(id);
    return id;
  }) as typeof target.setTimeout;
  target.clearTimeout = ((id?: number) => {
    if (id === undefined || !due.delete(id)) clear.call(target, id);
  }) as typeof target.clearTimeout;
}
