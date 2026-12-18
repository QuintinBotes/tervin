/**
 * Spike 049's harness page (`ui/spike049.html`), driven over the DevTools protocol by
 * `specs/049-dom-command-cards/spike/measure.mjs` in headless Chromium. It is a pane reduced to
 * the two things the spike measures: a column of DOM cards above a real, opened xterm grid.
 *
 * **Dev only and never shipped**: `vite build` names its inputs and this page is not one. It
 * stands in for neither WKWebView nor the app: no Tauri, no PTY, no daemon. Bytes are a real
 * zsh session recorded to a file and real `ls -G` and `git diff --color` output the driver
 * passes in.
 */

import "@xterm/xterm/css/xterm.css";
import { Terminal } from "@xterm/xterm";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebglAddon } from "@xterm/addon-webgl";
import { attachHistory, historyCards, listenForMarks, subscribeHistory } from "./history";
import { parseOutput } from "./outputparse";
import type { CardRow } from "./wellc";

/** The spike's shape of a release, over the shipped history: the n-th `C` and its rows. */
interface ReleasedCard {
  block: number | null;
  lines: CardRow[];
}

function attachRelease(term: Terminal, onRelease: (cards: ReleasedCard[]) => void, clear: () => void): void {
  const id = `spike-${Math.random()}`;
  const history = attachHistory(id, term, clear);
  let seen = 0;
  subscribeHistory(() => {
    const all = historyCards(id);
    if (all.length <= seen) return;
    onRelease(all.slice(seen).map((c) => ({ block: c.ordinal, lines: [...c.prompt, ...c.lines] })));
    seen = all.length;
  });
  listenForMarks(term, history);
}

const FOLD_ROWS = 10;

const style = document.createElement("style");
style.textContent = `
  body { margin: 0; background: #0b0d10; color: #e5e8e5; font: 13px/1.4 Menlo, monospace; }
  #pane { width: 800px; height: 600px; display: flex; flex-direction: column; }
  #col { flex: 1; overflow-y: auto; }
  #cards { padding: 12px; display: flex; flex-direction: column; gap: 12px; }
  #cards.cv article { content-visibility: auto; contain-intrinsic-size: auto 220px; }
  article { border: 1px solid #2a2f36; border-radius: 10px; overflow: hidden; }
  article header { padding: 6px 10px; background: #14181d; }
  article .body { padding: 8px 10px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
  article button { margin: 0 10px 8px; }
  #grid { height: ${24 * 17}px; }
`;
document.head.append(style);

const pane = document.getElementById("pane") as HTMLDivElement;
const col = document.createElement("div");
col.id = "col";
const cards = document.createElement("div");
cards.id = "cards";
const gridBox = document.createElement("div");
gridBox.id = "grid";
col.append(cards, gridBox);
pane.append(col);

const renderer = new URLSearchParams(location.search).get("renderer") ?? "dom";
let term: Terminal;
let rung = "dom";

function openGrid(scrollback: number): Terminal {
  term?.dispose();
  gridBox.replaceChildren();
  const t = new Terminal({ cols: 80, rows: 24, scrollback, allowProposedApi: true, fontSize: 13 });
  t.loadAddon(new Unicode11Addon());
  t.unicode.activeVersion = "11";
  t.open(gridBox);
  rung = "dom";
  if (renderer === "webgl") {
    try {
      t.loadAddon(new WebglAddon());
      rung = "webgl";
    } catch (error) {
      rung = `dom (webgl failed: ${String(error)})`;
    }
  }
  term = t;
  return t;
}

function lineElement(row: CardRow): HTMLDivElement {
  const div = document.createElement("div");
  for (const run of row) {
    const span = document.createElement("span");
    span.textContent = run.text;
    if (run.fg) span.style.color = run.fg;
    if (run.bg) span.style.background = run.bg;
    if (run.bold) span.style.fontWeight = "bold";
    if (run.underline) span.style.textDecoration = "underline";
    div.append(span);
  }
  // An empty line still takes a line's height, as the grid's blank row does.
  if (row.length === 0) div.append(document.createElement("br"));
  return div;
}

function cardElement(command: string, lines: CardRow[], folded: boolean): HTMLElement {
  const article = document.createElement("article");
  const header = document.createElement("header");
  header.textContent = command;
  const body = document.createElement("div");
  body.className = "body";
  const hidden = folded && lines.length - FOLD_ROWS >= 3 ? lines.length - FOLD_ROWS : 0;
  for (const row of lines.slice(hidden)) body.append(lineElement(row));
  article.append(header, body);
  if (hidden > 0) {
    const button = document.createElement("button");
    button.textContent = `Show ${hidden} more lines`;
    article.append(button);
  }
  return article;
}

const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
const write = (data: string | Uint8Array) => new Promise<void>((resolve) => term.write(data, resolve));
const bytesOf = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const textOf = (row: CardRow) => row.map((r) => r.text).join("");

function stats(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return { n: samples.length, p50: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] ?? 0 };
}

function gridRows(): string[] {
  const out: string[] = [];
  const buffer = term.buffer.active;
  for (let y = 0; y < buffer.length; y++) out.push(buffer.getLine(y)?.translateToString(true) ?? "");
  while (out.length > 0 && out[out.length - 1] === "") out.pop();
  return out;
}

const spike = {
  /**
   * The real zsh session through an opened grid with the release attached: unknown 1 with a
   * renderer drawing, then each snapshot swapped in place for its stored rendering (T006).
   */
  async session(sessionB64: string) {
    cards.replaceChildren();
    openGrid(1000);
    const released: ReleasedCard[] = [];
    const releaseMs: number[] = [];
    let t0 = 0;
    attachRelease(
      term,
      (batch) => released.push(...batch),
      () => {
        term.clear();
        releaseMs.push(performance.now() - t0);
      },
    );
    term.parser.registerOscHandler(133, (d) => {
      if (d.startsWith("A")) t0 = performance.now();
      return false;
    });
    const session = bytesOf(sessionB64);
    // The bytes go in as the PTY delivered them to the capture: in chunks, not one write.
    for (let i = 0; i < session.length; i += 1024) await write(session.subarray(i, i + 1024));
    await nextFrame();
    await nextFrame();
    const elements = released.map((card) => {
      const el = cardElement(textOf(card.lines[1] ?? []), card.lines, false);
      cards.append(el);
      return el;
    });
    // The stored rendering: each Block's bytes from 133;C to 133;D, parsed offscreen.
    const C = "\x1b]133;C\x07";
    const text = new TextDecoder("latin1").decode(session);
    let from = 0;
    let swapped = 0;
    let same = 0;
    const differs: { command: string; snapshot: string[]; stored: string[] }[] = [];
    for (const [i, card] of released.entries()) {
      const c = text.indexOf(C, from) + C.length;
      const d = text.indexOf("\x1b]133;D", c);
      from = d;
      if (card.block === null || c < C.length || d < 0) continue;
      const stored = await parseOutput(session.subarray(c, d), term.cols);
      const snapshotOutput = card.lines.slice(2).map(textOf);
      if (JSON.stringify(stored.map(textOf)) === JSON.stringify(snapshotOutput)) same += 1;
      else
        differs.push({
          command: textOf(card.lines[1] ?? []),
          snapshot: snapshotOutput.slice(0, 4),
          stored: stored.map(textOf).slice(0, 4),
        });
      const el = cardElement(textOf(card.lines[1] ?? []), [...card.lines.slice(0, 2), ...stored], false);
      elements[i]?.replaceWith(el);
      swapped += 1;
    }
    await nextFrame();
    return {
      rung,
      cards: released.length,
      unattributed: released.filter((c) => c.block === null).length,
      swapped,
      storedEqualsSnapshot: same,
      differs,
      releaseMs: stats(releaseMs),
      gridAfter: gridRows(),
      commands: released.map((c) => textOf(c.lines[1] ?? [])),
    };
  },

  /** A selection across two cards, through the Selection API, and what it copies. */
  selectAcross(firstCard: number, lastCard: number) {
    const articles = cards.querySelectorAll("article .body");
    const a = articles[firstCard];
    const b = articles[lastCard];
    if (!a || !b) return null;
    const range = document.createRange();
    range.setStart(a, 0);
    range.setEnd(b, b.childNodes.length);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return selection?.toString() ?? null;
  },

  /** After the session: a resize, and the grid's rows read back. */
  async resize(cols: number, rows: number) {
    term.resize(cols, rows);
    await nextFrame();
    return gridRows();
  },

  /**
   * Form C's row 6 re-taken (T008's shape without the daemon): `rows` replayed rows, then the
   * session's first command, released. The rows are counted in the unattributed card and in
   * the grid, and the release is timed inside the parser handler.
   */
  async replay(rows: number, sessionB64: string) {
    cards.replaceChildren();
    openGrid(rows + 1000);
    const released: ReleasedCard[] = [];
    const releaseMs: number[] = [];
    let t0 = 0;
    term.parser.registerOscHandler(133, (d) => {
      if (d.startsWith("A")) t0 = performance.now();
      return false;
    });
    attachRelease(
      term,
      (batch) => released.push(...batch),
      () => {
        term.clear();
        releaseMs.push(performance.now() - t0);
      },
    );
    let chunk = "";
    for (let i = 1; i <= rows; i++) {
      chunk += `\x1b[3${i % 8}mreplayed\x1b[0m row ${i}\r\n`;
      if (i % 1000 === 0) {
        await write(chunk);
        chunk = "";
      }
    }
    await write(chunk);
    const before = term.buffer.active.length;
    const session = bytesOf(sessionB64);
    const second = new TextDecoder("latin1").decode(session).indexOf("\x1b]133;A", 10);
    // Up to and through the prompt after the first command.
    const firstPromptAfter = new TextDecoder("latin1").decode(session).indexOf("\x1b]133;B", second + 40);
    await write(session.subarray(second, firstPromptAfter + 8));
    await nextFrame();
    const unattributed = released.filter((c) => c.block === null);
    const replayedInCards = unattributed
      .flatMap((c) => c.lines.map(textOf))
      .filter((l) => l.startsWith("replayed row ")).length;
    const t1 = performance.now();
    const el = cardElement("Output the pane supervisor replayed", unattributed[0]?.lines ?? [], true);
    cards.append(el);
    await nextFrame();
    return {
      rung,
      bufferBefore: before,
      unattributedCards: unattributed.length,
      replayedInCards,
      blockCards: released.length - unattributed.length,
      gridAfter: gridRows(),
      releaseMs,
      foldedCardMs: performance.now() - t1,
    };
  },

  /** `n` released cards of real styled output, built from stored bytes (T007). */
  async build(n: number, sourcesB64: string[], folded: boolean, cv: boolean) {
    cards.replaceChildren();
    cards.classList.toggle("cv", cv);
    openGrid(1000);
    await write("spike % ");
    const sources = sourcesB64.map(bytesOf);
    const t0 = performance.now();
    const parsed: CardRow[][] = [];
    for (let i = 0; i < n; i++) parsed.push(await parseOutput(sources[i % sources.length]!, 80));
    const t1 = performance.now();
    const fragment = document.createDocumentFragment();
    let lines = 0;
    for (const [i, rows] of parsed.entries()) {
      lines += rows.length;
      fragment.append(cardElement(`command ${i + 1}`, rows, folded));
    }
    cards.append(fragment);
    col.scrollTop = col.scrollHeight;
    const t2 = performance.now();
    await nextFrame();
    await nextFrame();
    const t3 = performance.now();
    return {
      rung,
      parseMs: t1 - t0,
      domMs: t2 - t1,
      toPaintMs: t3 - t1,
      lines,
      elements: cards.getElementsByTagName("*").length,
      scrollHeight: col.scrollHeight,
    };
  },

  /**
   * What a parse costs, separated from what waiting for it costs: `n` Blocks parsed one
   * `parseOutput` at a time, against the same bytes in one write to a plain terminal.
   */
  async parseCost(n: number, sourcesB64: string[]) {
    const sources = sourcesB64.map(bytesOf);
    const t0 = performance.now();
    for (let i = 0; i < n; i++) await parseOutput(sources[i % sources.length]!, 80);
    const t1 = performance.now();
    const all = new Uint8Array(sources.reduce((s, b) => s + b.length, 0) * (n / sources.length));
    let at = 0;
    for (let i = 0; i < n; i++) {
      const b = sources[i % sources.length]!;
      all.set(b, at);
      at += b.length;
    }
    const plain = new Terminal({ cols: 80, rows: 24, scrollback: 200_000, allowProposedApi: true });
    const t2 = performance.now();
    await new Promise<void>((resolve) => plain.write(all, resolve));
    const t3 = performance.now();
    plain.dispose();
    return { n, perBlockMs: (t1 - t0) / n, oneWriteMs: t3 - t2, bytes: all.length };
  },

  /** Scroll the column top to bottom, `step` pixels a frame; frame intervals. */
  async scroll(step: number) {
    col.scrollTop = 0;
    await nextFrame();
    const deltas: number[] = [];
    let last = await nextFrame();
    while (col.scrollTop + col.clientHeight < col.scrollHeight - 1) {
      col.scrollTop += step;
      const now = await nextFrame();
      deltas.push(now - last);
      last = now;
    }
    return { frames: deltas.length, interval: stats(deltas) };
  },

  /** One key's worth of output in the grid, write to the frame after xterm rendered it. */
  async typing(samples: number) {
    const latencies: number[] = [];
    for (let i = 0; i < samples; i++) {
      const t0 = performance.now();
      const rendered = new Promise<void>((resolve) => {
        const d = term.onRender(() => {
          d.dispose();
          resolve();
        });
      });
      await write("x");
      await rendered;
      await nextFrame();
      latencies.push(performance.now() - t0);
    }
    return stats(latencies);
  },
};

Object.assign(window, { spike, spikeReady: true });
