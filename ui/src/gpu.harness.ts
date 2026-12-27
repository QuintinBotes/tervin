/**
 * A stand-in for the GPU, so the real WebGL addon can draw in jsdom.
 *
 * jsdom has no graphics driver, which is the one thing replaced here: `getContext` answers with
 * objects that accept every call and draw nothing. xterm, `@xterm/addon-webgl` and everything
 * of Tervin's run as shipped, and a test reads what they did: which contexts are alive, how many
 * times each was drawn to, and what the addon believes it drew.
 */

import type { Terminal } from "@xterm/xterm";

export interface FakeContext {
  canvas: HTMLCanvasElement;
  lost: boolean;
  draws: number;
}

/** Every WebGL context asked for since `installGpu`, in order. */
export let contexts: FakeContext[] = [];

/** Contexts on a canvas that is still in the page, which is the panes drawn with WebGL. */
export const attached = () => contexts.filter((c) => c.canvas.isConnected && !c.lost);

let refuse = false;
/** Have the driver turn the next contexts down, or take them again. */
export const refuseContexts = (on: boolean) => {
  refuse = on;
};

const anyCall = (own: Record<string, unknown>) =>
  new Proxy(own, {
    get: (target, key) => (key in target ? target[key as string] : (target[key as string] = () => ({}))),
    set: (target, key, value) => ((target[key as string] = value), true),
  });

/** Returns what puts jsdom's own `getContext` back. */
export function installGpu(): () => void {
  contexts = [];
  refuse = false;
  // The one drawing type the image addon constructs by name, which jsdom has none of.
  (globalThis as { ImageData?: unknown }).ImageData ??= class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
    ) {}
  };
  const made = new WeakMap<HTMLCanvasElement, unknown>();
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
    const held = made.get(this);
    if (held) return held;
    let context: unknown;
    if (kind === "webgl2") {
      if (refuse) return null;
      const state: FakeContext = { canvas: this, lost: false, draws: 0 };
      contexts.push(state);
      context = anyCall({
        MAX_TEXTURE_SIZE: 1,
        MAX_TEXTURE_IMAGE_UNITS: 2,
        getParameter: (what: number) => (what === 1 ? 4096 : 16),
        getShaderParameter: () => true,
        getProgramParameter: () => true,
        isContextLost: () => state.lost,
        drawElementsInstanced: () => state.draws++,
      });
    } else {
      context = anyCall({
        canvas: this,
        measureText: (text: string) => ({ width: text.length * 8, fontBoundingBoxAscent: 12, fontBoundingBoxDescent: 3 }),
        getImageData: (_x: number, _y: number, w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
          width: w,
          height: h,
        }),
      });
    }
    made.set(this, context);
    return context;
  } as typeof real;
  return () => {
    HTMLCanvasElement.prototype.getContext = real;
  };
}

/** WebKit taking a context back, which it does to the least recently used at the seventeenth. */
export function loseContext(context: FakeContext): void {
  context.lost = true;
  context.canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
}

/** The rows the WebGL addon last drew, read from its own model, or null with no addon in. */
export function drawnRows(term: Terminal): string[] | null {
  const renderer = (
    term as unknown as {
      _core: { _renderService: { _renderer: { value: { _model?: { cells: Uint32Array } } } } };
    }
  )._core._renderService._renderer.value;
  const cells = renderer._model?.cells;
  if (!cells) return null;
  return Array.from({ length: term.rows }, (_, y) =>
    Array.from({ length: term.cols }, (_, x) => String.fromCharCode(cells[(y * term.cols + x) * 4] || 32))
      .join("")
      .trimEnd(),
  );
}
