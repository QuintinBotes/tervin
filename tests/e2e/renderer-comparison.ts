/**
 * Tervin's half of the renderer comparison published in `docs/PERFORMANCE.md`.
 *
 * `scripts/renderer-comparison.sh` drives every *other* terminal on the machine by
 * handing it a generated runner script. Tervin cannot be driven that way — there is no
 * `tervin -e`, and pointing `$SHELL` at the runner measures the wrong thing entirely,
 * because Tervin spawns `$SHELL` as a plain subprocess at startup to enumerate aliases
 * and completions, so the runner executes on a pipe with no controlling terminal and
 * reports a number that never touched a renderer. Observed, not reasoned: `tty` in that
 * process answers `not a tty`.
 *
 * So the runner is *typed into a real pane* instead, by `renderer-comparison.e2e.ts`.
 * The instrument is the same generated script either way, which is the whole point:
 * every row in the published table is `bash`'s own `%R` for one `cat` of one corpus.
 *
 * This file holds the arithmetic and the file layout so they can be tested without a
 * window — see `renderer-comparison.test.ts`. Nothing here launches anything.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Where both halves of the comparison leave their results. */
export const comparisonDir = path.join(repoRoot, "artifacts", "renderer-comparison");

/** What Tervin's half writes, beside the competitors' `competitors.json`. */
export const tervinResultFile = path.join(comparisonDir, "tervin.json");

/** The corpus every row is measured against, in bytes. Kept in step with the script. */
export const CORPUS_BYTES = 16_000_000;

/**
 * Ask the script for a runner, and answer with its path.
 *
 * Shelling out rather than reimplementing it, so there is no second copy of the timing
 * loop to drift: a change to how a round is timed changes both halves or neither.
 */
export function writeRunner(slug: string): string {
  return execFileSync(path.join(repoRoot, "scripts", "renderer-comparison.sh"), [
    "--runner",
    slug,
  ])
    .toString()
    .trim();
}

/** The files a runner writes, given the path the script printed. */
export function runnerFiles(runner: string): {
  ready: string;
  done: string;
  elapsed: string;
} {
  const dir = path.dirname(runner);
  const slug = path.basename(runner).replace(/^runner-/, "").replace(/\.sh$/, "");
  return {
    ready: path.join(dir, `${slug}.ready`),
    done: path.join(dir, `${slug}.done`),
    elapsed: path.join(dir, `${slug}.elapsed`),
  };
}

/**
 * The rounds a runner recorded, in seconds.
 *
 * A line that is not a number is dropped rather than coerced, and the caller sees a
 * short list instead of a zero: `bash` writes its `%R` one line per round, and anything
 * else in that file — a shell diagnostic, a partial write — is not a round that
 * happened. Reading it as `0` would turn a failed round into an infinitely fast one.
 */
export function roundsFrom(elapsed: string): number[] {
  return elapsed
    .split("\n")
    .map((line) => Number(line.trim()))
    .filter((seconds) => Number.isFinite(seconds) && seconds > 0);
}

/** The median of a list, which is what every published figure here reports. */
export function median(values: number[]): number {
  if (values.length === 0) throw new Error("no rounds to take a median of");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Throughput in MiB/s for one round of the corpus. */
export function mibPerSecond(seconds: number, bytes = CORPUS_BYTES): number {
  if (!(seconds > 0)) throw new Error(`a round cannot have taken ${seconds}s`);
  return bytes / seconds / (1024 * 1024);
}

/** Resident set of a process in KiB, or null when it is not running. */
export function residentKib(pid: number): number | null {
  try {
    const raw = execFileSync("/bin/ps", ["-o", "rss=", "-p", String(pid)], {
      encoding: "utf8",
    }).trim();
    const kib = Number(raw);
    return Number.isFinite(kib) ? kib : null;
  } catch {
    return null;
  }
}

/**
 * The summed resident set of a whole window's processes, and how many answered.
 *
 * The count travels with the total because it is the thing that makes the total
 * readable: 150 MiB across four processes and 150 MiB across one are different claims,
 * and a WebKit helper that has already exited would otherwise silently lower the
 * figure rather than showing up as a missing process.
 */
export function residentTotalKib(pids: number[]): { kib: number; counted: number } {
  let kib = 0;
  let counted = 0;
  for (const pid of pids) {
    const one = residentKib(pid);
    if (one === null) continue;
    kib += one;
    counted += 1;
  }
  return { kib, counted };
}

/** What Tervin's half of the table records. */
export interface TervinMeasurement {
  measured_at: string;
  machine: string;
  /** The rung of the `webgl → canvas → dom` ladder this pane was pinned to. */
  renderer_pinned: string | null;
  /** Where it stepped down to, if it stepped down. Null is the claim that it did not. */
  renderer_fell_back_to: string | null;
  binary: string;
  profile: "debug" | "release";
  corpus_bytes: number;
  rounds: number[];
  median_seconds: number;
  mib_per_second: number;
  /** What the Block engine timed for the same command, off its `133;C`/`133;D` marks. */
  block_duration_ms: number | null;
  idle_rss_kib: number;
  loaded_rss_kib: number;
  processes: number;
}

export function writeTervinResult(result: TervinMeasurement): void {
  fs.mkdirSync(comparisonDir, { recursive: true });
  fs.writeFileSync(tervinResultFile, `${JSON.stringify(result, null, 2)}\n`);
}
