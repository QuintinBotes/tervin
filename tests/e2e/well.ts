/**
 * The arithmetic and the file layout behind `docs/PERFORMANCE.md`'s section "The glass
 * well, form A", and behind the form B rows in `well.json` that were taken before that
 * prototype was deleted on 2026-09-13.
 *
 * `well.e2e.ts` is the half that needs a window: it opens the real application, makes
 * real Blocks in a real pane and reads timestamps back over WebDriver. This file holds
 * the arithmetic, file layout and probe helpers the spec serializes into that window.
 * They live here so tests can check the arithmetic and drive the probes against real
 * xterm under jsdom without launching the application.
 *
 * `well.test.ts` holds the arithmetic; `well-probe.dom.test.ts` holds the probes and the
 * drain evidence. Nothing here launches anything.
 *
 * ## What the numbers are
 *
 * Every timing in the section is a median of five with the range beside it, which is the
 * register the rest of `PERFORMANCE.md` uses. `median` comes from `renderer-comparison.ts`
 * rather than being written a second time here: two medians in one document that could
 * disagree is one more than the document needs.
 *
 * A reading that could not be taken is `notTaken(reason)` and never a number. The
 * function refuses a blank reason, because "not taken" with nothing after it is the same
 * sentence as silence.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { artifactDir } from "./app";
import { median } from "./renderer-comparison";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(moduleDir, "..", "..");

/**
 * One frame of a display running at 60 Hz, in milliseconds.
 *
 * The exact sixtieth rather than the 16.7 the document prints, because a fraction
 * computed against a rounded budget is a fraction of a different question. The document
 * rounds it for the reader; the arithmetic never does.
 */
export const FRAME_BUDGET_MS = 1000 / 60;

/** Where the well's evidence pictures are committed. */
export const WELL_PICTURE_DIR = path.join(moduleDir, "baselines", "well");

/** Where a run leaves its raw readings, beside the other e2e artefacts. */
export const WELL_ARTEFACT_DIR = path.join(artifactDir, "well");

/** The file every scenario appends its readings to. */
export const wellResultFile = path.join(WELL_ARTEFACT_DIR, "well.json");

/** Evidence survives a refusal, so a missed callback has a named end of the walk. */
export interface WalkProbeEvidence {
  fired: boolean;
  element: boolean;
  line: number;
  bufferLengthAtInstall: number;
}

export interface WalkProbeReadiness {
  ready: boolean;
  low: WalkProbeEvidence | null;
  high: WalkProbeEvidence | null;
}

/** Warm-up callbacks must not enter the samples that a row publishes. */
export interface WalkProbeState {
  walk: number[];
  lowAt: number;
  sampling: boolean;
  probes: (() => void)[];
  extra: (() => void)[];
  ends: Partial<Record<"low" | "high", () => WalkProbeEvidence>>;
  evidence: () => WalkProbeReadiness;
}

/**
 * Runs in the page, with the viewport parked by the caller as before. The marker
 * arithmetic and onRender interval are unchanged; only observed readiness can arm them.
 */
export function registerWalkProbe(paneId: string, which: "low" | "high"): boolean {
  const w = window as unknown as {
    __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
    __well?: WalkProbeState;
  };
  const term = w.__tervinWell.handles.get(paneId)!.term;
  if (!w.__well) {
    const ends: WalkProbeState["ends"] = {};
    w.__well = {
      walk: [], lowAt: 0, sampling: false, probes: [], extra: [], ends,
      evidence: () => {
        const low = ends.low?.() ?? null;
        const high = ends.high?.() ?? null;
        return { ready: !!(low?.fired && low.element && high?.fired && high.element), low, high };
      },
    };
  }
  const state = w.__well;
  const buffer = term.buffer.active;
  const bufferLengthAtInstall = buffer.length;
  const line = which === "low" ? buffer.viewportY : buffer.baseY + buffer.cursorY;
  const marker = term.registerMarker(line - (buffer.baseY + buffer.cursorY));
  if (!marker) return false;
  const decoration = term.registerDecoration({ marker, x: 0, width: 1, height: 1, layer: "top" });
  if (!decoration) {
    marker.dispose();
    return false;
  }
  let fired = false;
  decoration.onRender(() => {
    fired = true;
    if (!state.sampling) return;
    if (which === "low") {
      state.lowAt = performance.now();
    } else if (state.lowAt > 0) {
      state.walk.push(performance.now() - state.lowAt);
      state.lowAt = 0;
    }
  });
  state.ends[which] = () => ({
    fired,
    element: decoration.element?.isConnected === true,
    line: marker.line,
    bufferLengthAtInstall,
  });
  state.probes.push(() => {
    decoration.dispose();
    marker.dispose();
  });
  return true;
}

/**
 * Serialized into the page by WebDriver, so this helper has no module dependencies.
 *
 * Block completion crosses a different transport from terminal bytes. A quiet buffer
 * alone can therefore be an unfinished one. Require the final command's echo, every
 * output row and its following prompt, plus a write callback and a quiet parsing interval.
 * `onWriteParsed` also notices writes after scrollback fills, when length stops changing.
 * This is for this spec's finite `seq` workload; it cannot certify an idle background job.
 */
export async function waitForWalkDrain(
  paneId: string,
  finalCommand: string,
  outputRows: number,
  timeoutMs: number,
  quietMs: number,
  pollMs: number,
): Promise<{ ready: boolean; finalOutput: boolean; parsed: number; bufferLength: number }> {
  const w = window as unknown as {
    __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
    __pump: { queue: [number, FrameRequestCallback][] };
  };
  const term = w.__tervinWell.handles.get(paneId)!.term;
  let parsed = 0;
  let lastParsed = Date.now();
  let fenced = false;
  const listener = term.onWriteParsed(() => {
    parsed++;
    lastParsed = Date.now();
  });
  const deadline = Date.now() + timeoutMs;
  try {
    term.write("", () => { fenced = true; });
    for (;;) {
      const due = w.__pump.queue;
      w.__pump.queue = [];
      for (const entry of due) entry[1](performance.now());
      const buffer = term.buffer.active;
      const cursor = buffer.baseY + buffer.cursorY;
      const text = (line: number): string => buffer.getLine(line)?.translateToString(true) ?? "";
      let finalOutput = text(cursor - outputRows - 1).endsWith(finalCommand) &&
        /^tervin [#%] $/.test(buffer.getLine(cursor)?.translateToString(false, 0, buffer.cursorX) ?? "");
      for (let row = 1; row <= outputRows && finalOutput; row++) {
        finalOutput = text(cursor - outputRows - 1 + row) === String(row);
      }
      const ready = fenced && finalOutput && Date.now() - lastParsed >= quietMs;
      if (ready || Date.now() >= deadline) {
        return { ready, finalOutput, parsed, bufferLength: buffer.length };
      }
      await new Promise<void>((resolve) => setTimeout(resolve, pollMs));
    }
  } finally {
    listener.dispose();
  }
}

/**
 * Registration is not evidence of a working probe. Require a callback from each end
 * and an element still attached to the document before the timing loop can be armed.
 * A refresh retries creation only on the parked viewport; it never relocates a marker
 * to turn a failed bracket into a timing of a different part of the walk.
 * Like the drain helper, this runs as a serialized function inside the measured page.
 */
export async function waitForWalkProbes(
  paneId: string,
  timeoutMs: number,
  pollMs: number,
): Promise<WalkProbeReadiness> {
  const w = window as unknown as {
    __tervinWell: { handles: Map<string, { term: import("@xterm/xterm").Terminal }> };
    __well: { evidence: () => WalkProbeReadiness };
    __pump: { queue: [number, FrameRequestCallback][] };
  };
  const term = w.__tervinWell.handles.get(paneId)!.term;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    term.refresh(0, term.rows - 1);
    const due = w.__pump.queue;
    w.__pump.queue = [];
    for (const entry of due) entry[1](performance.now());
    const seen = w.__well.evidence();
    if (seen.ready || Date.now() >= deadline) return seen;
    await new Promise<void>((resolve) => setTimeout(resolve, pollMs));
  }
}

/**
 * A rectangle in device pixels, the unit a screenshot is cropped in.
 *
 * `x` and `y` rather than `left` and `top`, because this is the shape `image.ts`'s `crop`
 * takes and a second spelling of the same rectangle is a conversion waiting to be written
 * the wrong way round.
 */
export interface DevicePixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A rectangle as `getBoundingClientRect` reports it, in CSS pixels. */
export interface CssRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * A CSS rectangle in the unit a screenshot is cropped in.
 *
 * Rounded rather than truncated, and rounded at the edges rather than on the size: a
 * width taken from a rounded left and an unrounded right drifts by a pixel per crop, and
 * a picture of a card is a picture of an edge.
 */
export function deviceRectFrom(rect: CssRect, devicePixelRatio: number): DevicePixelRect {
  const x = Math.round(rect.left * devicePixelRatio);
  const y = Math.round(rect.top * devicePixelRatio);
  return {
    x,
    y,
    width: Math.round((rect.left + rect.width) * devicePixelRatio) - x,
    height: Math.round((rect.top + rect.height) * devicePixelRatio) - y,
  };
}

/**
 * The gaps between a list of timestamps, in the order they were recorded.
 *
 * A gap that is not a positive finite number is dropped rather than coerced, for the
 * reason `roundsFrom` drops a round that is not a number: a zero divides into an infinite
 * frame rate and would be published as one. Two identical `requestAnimationFrame`
 * timestamps are the same frame reported twice, which is not a frame that took no time.
 */
export function deltasFrom(stamps: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < stamps.length; i++) {
    const delta = stamps[i]! - stamps[i - 1]!;
    if (Number.isFinite(delta) && delta > 0) out.push(delta);
  }
  return out;
}

/** What a list of frame gaps says about the frames. */
export interface FrameStats {
  /** How many gaps, which is one fewer than the timestamps they came from. */
  frames: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
  /** Gaps shorter than one frame at 60 Hz. */
  underBudget: number;
  /** That count over `frames`, which is the figure the section publishes. */
  fractionUnderBudget: number;
}

/**
 * The published shape of a sampling run.
 *
 * The fraction under budget is the claim row (6) is about, and it is deliberately not a
 * frame rate: a mean of the gaps would hide the stalls, and the whole question about
 * twelve panes of `yes` is what the stalls are.
 */
export function frameStats(deltas: number[], budgetMs = FRAME_BUDGET_MS): FrameStats {
  if (deltas.length === 0) throw new Error("no frames to describe");
  const under = deltas.filter((delta) => delta < budgetMs).length;
  return {
    frames: deltas.length,
    medianMs: median(deltas),
    minMs: Math.min(...deltas),
    maxMs: Math.max(...deltas),
    underBudget: under,
    fractionUnderBudget: under / deltas.length,
  };
}

/**
 * One pixel of a decoded frame, as `[r, g, b, a]`.
 *
 * Here because a comparison count is not always the reading. Two pictures of the well can
 * differ by a value smaller than any threshold worth setting, and the question row 3 asks
 * is what colour reached the screen rather than how many pixels moved: the answer is four
 * numbers at a named coordinate.
 */
export function pixelAt(
  image: { width: number; height: number; data: Buffer },
  x: number,
  y: number,
): [number, number, number, number] {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) {
    throw new Error(`(${x}, ${y}) is outside a ${image.width}x${image.height} frame`);
  }
  const at = (y * image.width + x) * 4;
  return [image.data[at]!, image.data[at + 1]!, image.data[at + 2]!, image.data[at + 3]!];
}

/** A pixel as the `#RRGGBB` a chrome would have written, for a row in the section. */
export function hexOf(pixel: [number, number, number, number]): string {
  return `#${pixel
    .slice(0, 3)
    .map((channel) => channel.toString(16).padStart(2, "0").toUpperCase())
    .join("")}`;
}

/** The smallest and largest of a list, which is the range a median is published with. */
export function rangeOf(values: number[]): [number, number] {
  if (values.length === 0) throw new Error("no values to take a range of");
  return [Math.min(...values), Math.max(...values)];
}

/**
 * One measurement's answer: a number, or the reason there is not one.
 *
 * Two shapes rather than a nullable number, so a reading with nothing in it cannot be
 * written down without saying why. The honesty rule in the shape of a type, and the
 * refusal below is what makes it more than a field name.
 *
 * A refused reading may still carry what *was* seen, in `observed`. That is not a way
 * back to `taken`: the row stays refused and a reader parsing `well.json` sees a
 * measurement that was not taken, which is the whole point of the split. It exists because
 * a row can fail to answer the question it was asked and still have looked at something,
 * and throwing that away would leave the next person with the refusal and no evidence.
 */
export type Reading =
  | { taken: true; readings: unknown }
  | { taken: false; reason: string; observed?: unknown };

/**
 * A measurement that was not taken, with the reason it was not, and optionally what was
 * seen while failing to take it.
 */
export function notTaken(reason: string, observed?: unknown): Reading {
  const said = reason.trim();
  if (said.length === 0) {
    throw new Error(
      "a measurement that was not taken has to say why; an empty reason is the same as " +
        "leaving the row out",
    );
  }
  return observed === undefined
    ? { taken: false, reason: said }
    : { taken: false, reason: said, observed };
}

/** A measurement that was taken, and what it read. */
export function taken(readings: unknown): Reading {
  return { taken: true, readings };
}

/**
 * Which prototype of the well a reading is about.
 *
 * Both forms numbered their rows from one, so without this the artefact holds two
 * measurement 2s and nothing in it says which is the refresh walk and which is the mount
 * cost. The field is required rather than defaulted for that reason: a run that forgot to
 * say would be filed under whichever form the reader assumed.
 *
 * `"b"` is still a value this can hold, and that is the point of keeping it: the prototype
 * was deleted on 2026-09-13 but the rows it was measured under are in `well.json` and in
 * `docs/PERFORMANCE.md`, and an artefact that could no longer name them would leave
 * fourteen timings filed under the form that did not produce them.
 *
 * `"c"` is the third prototype, measured on 2026-09-19: a finished Block as plain DOM read
 * out of xterm's buffer, with the finished rows taken out of the live grid. It numbers its
 * rows from one as the other two do, which is the whole reason this field exists.
 */
export type WellForm = "a" | "b" | "c";

/** One scenario's contribution to the section. */
export interface WellRun {
  /** Which form's section this row belongs to. */
  form: WellForm;
  /**
   * The row in that form's part of `PERFORMANCE.md`: 1 through 7 for A, 1 through 4 for B.
   *
   * Form A's (7) is no longer written by anything: it measured the Block card's collapse
   * chevron, which R17 deleted on 2026-09-20 along with its scenario. The readings already
   * in `well.json` keep the number, which is the whole reason this is a value rather than a
   * position in a list.
   */
  measurement: number;
  /** What the row claims, in the scenario's own words. */
  title: string;
  measured_at: string;
  /** The method line this reading was taken under. See `methodLine`. */
  method: string;
  reading: Reading;
}

/**
 * A list of timings as the section publishes one: how many, the median, and the range.
 *
 * Here rather than written out at each row because one row publishes several of these (form
 * B's four published fourteen between them), and a median computed one way in one row
 * and another way in the next is exactly the drift `well.test.ts` exists to catch. Refuses an empty list, because
 * "median of nothing" is a number a reader would take for a measurement.
 */
export function spread(values: number[]): {
  runs: number;
  median: number;
  range: [number, number];
} {
  if (values.length === 0) throw new Error("no values to summarise");
  return { runs: values.length, median: median(values), range: rangeOf(values) };
}

/** The shape `well.json` holds on disk. */
export interface WellResultFile {
  runs: WellRun[];
}

/** Everything collected so far, or none. A missing or unreadable file is an empty start. */
export function readWellRuns(file = wellResultFile): WellRun[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const runs = (parsed as { runs?: unknown }).runs;
  return Array.isArray(runs) ? (runs as WellRun[]) : [];
}

/**
 * Append one scenario's reading and answer with the file as it now stands.
 *
 * Appends rather than overwrites, so a spec run twice collects both runs and the second
 * cannot quietly replace a reading the first took. Form A's rows are one scenario each and
 * they are written by seven separate calls.
 */
export function appendWellRun(run: WellRun, file = wellResultFile): WellResultFile {
  const runs = [...readWellRuns(file), run];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ runs }, null, 2)}\n`);
  return { runs };
}

/** What every published number here is qualified by. */
export interface Method {
  /** The machine, in the form `PERFORMANCE.md` already writes it. */
  machine: string;
  /** The commit the build came from. */
  commit: string;
  /** The xterm.js the decorations are drawn by. */
  xterm: string;
  /** The rung of the renderer ladder the pane was pinned to. */
  renderer: string;
  /** Anything else the reader needs, such as an instrument that was reverted. */
  note?: string;
}

/**
 * The one sentence every row is read under.
 *
 * A number without its method is not a measurement, so this refuses a blank field rather
 * than printing a sentence with a hole in it. `note` is the one that may be absent,
 * because there is not always an instrument to declare.
 */
export function methodLine(method: Method): string {
  for (const [name, value] of Object.entries(method)) {
    if (name === "note") continue;
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new Error(`a method line cannot omit ${name}`);
    }
  }
  const parts = [
    method.machine,
    `commit ${method.commit}`,
    `@xterm/xterm ${method.xterm}`,
    `${method.renderer} renderer`,
  ];
  if (method.note && method.note.trim().length > 0) parts.push(method.note.trim());
  return `${parts.join("; ")}.`;
}

/**
 * The xterm.js the tree actually installed, read off the package rather than the manifest.
 *
 * `package.json` pins a version and `node_modules` holds one, and the row is about the
 * code that drew the decorations. Reading the manifest would publish the pin.
 */
export function xtermVersion(): string {
  const manifest = path.join(repoRoot, "node_modules", "@xterm", "xterm", "package.json");
  const parsed = JSON.parse(fs.readFileSync(manifest, "utf8")) as { version?: string };
  if (!parsed.version) throw new Error(`${manifest} names no version`);
  return parsed.version;
}

/**
 * Is this machine's screen locked, or could it not be established?
 *
 * Here because it is the difference between two measurements that look the same. WebKit
 * treats the window of a locked session as not visible and services no animation frame
 * for it, so a frame reading taken here is a reading of a window nothing was painting.
 * `IOConsoleUsers` carries the flag, and the key is absent while the session is unlocked.
 *
 * Null rather than false when `ioreg` could not be run, for the reason `physFootprintKib`
 * answers null: an unknown is not a no.
 */
export function screenIsLocked(): boolean | null {
  let raw: string;
  try {
    raw = execFileSync("/usr/sbin/ioreg", ["-n", "Root", "-d1", "-a"], { encoding: "utf8" });
  } catch {
    return null;
  }
  const at = raw.indexOf("CGSSessionScreenIsLocked");
  if (at < 0) return false;
  return /<true\s*\/>/.test(raw.slice(at, at + 120));
}

/** The commit the working tree is on, short. */
export function headCommit(): string {
  return execFileSync("/usr/bin/git", ["rev-parse", "--short", "HEAD"], {
    cwd: repoRoot,
    encoding: "utf8",
  }).trim();
}

/**
 * Where one evidence picture goes, given its name.
 *
 * A slug rather than any string, because these are committed files a reader finds by
 * name in a directory listing and a path separator in one of them would write outside
 * the directory the section points at.
 */
export function wellPicture(name: string): string {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) {
    throw new Error(
      `"${name}" is not a picture name: lower case, digits and single hyphens, so the ` +
        `file is findable in the directory the section names`,
    );
  }
  return path.join(WELL_PICTURE_DIR, `${name}.png`);
}

/** What was true of the window when a picture was taken. */
export interface PictureConditions {
  /** What the picture is evidence of, in a sentence. */
  shows: string;
  method: string;
  cssWidth: number;
  cssHeight: number;
  devicePixelRatio: number;
}

/**
 * Write a picture and the sidecar that says what it is.
 *
 * A picture on its own is an image of a window somebody cannot reproduce. The sidecar
 * carries the method line and the viewport, which is the same argument the baselines
 * README makes for the comparison pictures, applied to pictures that are evidence rather
 * than comparands.
 */
export function writeWellPicture(
  name: string,
  png: Buffer,
  conditions: PictureConditions,
): { picture: string; sidecar: string } {
  const picture = wellPicture(name);
  const sidecar = picture.replace(/\.png$/, ".json");
  fs.mkdirSync(path.dirname(picture), { recursive: true });
  fs.writeFileSync(picture, png);
  fs.writeFileSync(sidecar, `${JSON.stringify(conditions, null, 2)}\n`);
  return { picture, sidecar };
}
