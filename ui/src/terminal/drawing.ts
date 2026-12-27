/**
 * What one pane is drawn with, and letting go of it while nobody can see the pane (#927).
 *
 * A WebGL pane holds about 42 MiB for its drawing whatever is on it, and WebKit gives a page
 * sixteen contexts and takes the least recently used when a seventeenth is made. A pane out of
 * sight for `REST_AFTER_MS` disposes its addon, and one that comes back makes a new one. Only
 * the drawing goes: xterm stays, reads every byte and answers every program, so nothing here has
 * to know what is running.
 */

import { WebglAddon } from "@xterm/addon-webgl";
import type { Terminal } from "@xterm/xterm";
import { chooseRenderer, clearRendererAttempt, markRendererAttempt, type RendererMode } from "../lib/renderer";

/**
 * How long a pane is out of sight before it lets go of its drawing.
 *
 * A minute: longer than going to another tab, a zoom or Settings to look something up, so moving
 * about makes no contexts, and short against the hours a forgotten tab stays open, which is
 * where the memory is. Being wrong costs one new context when the pane is next shown.
 */
export const REST_AFTER_MS = 60_000;

/** The part of xterm's render service that has no public name. */
interface RenderService {
  _isPaused: boolean;
  _handleIntersectionChange(entry: { isIntersecting: boolean }): void;
  _renderRows(start: number, end: number): void;
}

/**
 * Make `change`, and draw the whole screen before this returns.
 *
 * xterm draws nothing for a pane it believes is hidden, and hears that one is back from an
 * `IntersectionObserver`, which is after the browser has painted: a new canvas would be an empty
 * pane for that frame. Its own belief is put back, because the observer reports only a change,
 * and a pane hidden again before it ran would otherwise go on drawing unseen. An xterm without
 * these names still draws, a frame late.
 */
function drawAtOnce(term: Terminal, change: () => void): void {
  const render = (term as unknown as { _core?: { _renderService?: RenderService } })._core?._renderService;
  if (typeof render?._renderRows !== "function" || typeof render._handleIntersectionChange !== "function") {
    change();
    return;
  }
  const paused = render._isPaused;
  render._handleIntersectionChange({ isIntersecting: true });
  try {
    change();
    render._renderRows(0, term.rows - 1);
  } catch {
    // `change` asked xterm for a refresh, so the frame after this one is drawn by xterm itself.
  } finally {
    render._isPaused = paused;
  }
}

/** The addon's own canvas. xterm's other layers each carry a class. */
const webglCanvas = (term: Terminal) =>
  term.element?.querySelector<HTMLCanvasElement>(".xterm-screen > canvas:not([class])") ?? null;

export class PaneDrawing {
  /**
   * The renderer this pane attached, not the one `chooseRenderer` asked for: activation can
   * throw, and a context can be lost later. For a pane out of sight it is what the pane was last
   * seen drawn with, so one that is resting is not reported as fallen back.
   */
  renderer: RendererMode = "dom";
  private webgl: WebglAddon | null = null;
  private shown = true;
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** After `term.open`, and after the attempt has been marked. */
  constructor(
    private readonly term: Terminal,
    /** Whether this pane may ask for WebGL. Goes false when WebGL refuses it. */
    private mayUseWebgl: boolean,
  ) {
    if (mayUseWebgl) this.attach();
  }

  /** The pane is out of sight. Asked again, it keeps the time it was first told. */
  hide(): void {
    this.shown = false;
    if (this.webgl) this.timer ??= setTimeout(() => this.release(), REST_AFTER_MS);
  }

  /**
   * The pane is on screen again. `fit` sizes the grid to its box.
   *
   * Fitted after the addon is in, because the two renderers round a cell's width differently and
   * a grid fitted with the other one tells the shell a size it then takes back.
   */
  show(fit: () => void): void {
    this.shown = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    // Taken in the last three seconds, which is how long the addon waits before it says so.
    if (this.webgl && webglCanvas(this.term)?.getContext("webgl2")?.isContextLost()) this.release();
    if (this.webgl || !this.mayUseWebgl) return;

    drawAtOnce(this.term, () => {
      // Asked again rather than remembered: DOM may have been pinned while this pane rested.
      if (chooseRenderer().mode === "webgl") {
        markRendererAttempt("webgl");
        this.attach();
        // Two frames, as the pane's first attempt is: the second begins once the first is painted.
        requestAnimationFrame(() => requestAnimationFrame(clearRendererAttempt));
      } else {
        this.renderer = "dom";
      }
      fit();
    });
  }

  /** The terminal is about to be disposed, and takes the addon with it. */
  dispose(): void {
    clearTimeout(this.timer);
  }

  private attach(): void {
    try {
      const webgl = new WebglAddon();
      // Not a crash: xterm's own renderer takes over. No other is asked for here, or a window
      // with more panes on screen than WebKit has contexts would take them from itself for ever;
      // `show` asks, once each time the pane comes back.
      webgl.onContextLoss(() => {
        this.release();
        if (this.shown) this.renderer = "dom";
      });
      this.term.loadAddon(webgl);
      this.webgl = webgl;
      this.renderer = "webgl";
    } catch {
      // The DOM renderer stays active: slower, still correct. There is no rung between the two
      // since xterm.js 6.0.0, which published no canvas addon.
      this.mayUseWebgl = false;
      this.renderer = "dom";
    }
  }

  private release(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const canvas = webglCanvas(this.term);
    this.webgl?.dispose();
    this.webgl = null;
    // The context lives until WebKit collects it, and its buffers are the canvas's size.
    if (canvas) canvas.width = canvas.height = 0;
  }
}
